import { normalizeAccount, writeAccount } from './accountStorage';
import {
  createSyncStorage,
  isTombstoneEntityType,
  toEpochMs,
} from './syncStorage';
import { withAtomicTransaction } from './transaction';
import {
  Account,
  BudgetRecord,
  Category,
  FinancialGoal,
  KyrosSyncDeltaV1,
  RecurringFrequency,
  RecurringTransaction,
  SQLiteDatabaseLike,
  SyncEntityCounts,
  SyncReconciliationResult,
  SyncStorage,
  TombstoneEntityType,
  TombstoneRecord,
  Transaction,
  TransactionType,
} from './types';
import { isValidCalendarDate, MAX_AMOUNT_MINOR_UNITS } from './validation';

const FREQUENCIES: ReadonlyArray<RecurringFrequency> = ['daily', 'weekly', 'monthly', 'yearly'];

/** Entity types in deletion order: dependents before the categories they point at. */
const TOMBSTONE_DELETE_ORDER: ReadonlyArray<TombstoneEntityType> = [
  'transaction',
  'recurring',
  'budget',
  'goal',
  'account',
  'category',
];

function emptyCounts(): SyncEntityCounts {
  return { inserted: 0, updated: 0, deleted: 0, skipped: 0 };
}

function isPositiveInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0;
}

function isNonNegativeInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

function isValidDate(value: unknown): value is string {
  return typeof value === 'string' && isValidCalendarDate(value);
}

function isConstraintError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /constraint|unique|foreign key|check/i.test(message);
}

/** A row's last-change timestamp, falling back to creation for legacy rows. */
function lastChanged(updatedAt: unknown, createdAt: number): number {
  const updated = toEpochMs(updatedAt);
  return updated > 0 ? updated : toEpochMs(createdAt);
}

interface SyncStateCache {
  accounts: Map<number, number>;
  tombstones: Map<string, number>;
  categories: Map<number, { type: TransactionType; updatedAt: number; isArchived: boolean }>;
  transactions: Map<number, number>;
  budgetsById: Map<number, { categoryId: number | null; updatedAt: number }>;
  budgetsByScope: Map<number | null, { id: number; updatedAt: number }>;
  goals: Map<number, number>;
  recurring: Map<number, number>;
}

function tombstoneKey(entityType: TombstoneEntityType, entityId: number): string {
  return `${entityType}:${entityId}`;
}

async function loadSyncStateCache(tx: SQLiteDatabaseLike): Promise<SyncStateCache> {
  const [tombRows, catRows, txRows, budgetRows, goalRows, recurringRows, accountRows] = await Promise.all([
    tx.getAllAsync<{ entity_type: string; entity_id: number; deleted_at: number }>(
      'SELECT entity_type, entity_id, deleted_at FROM deleted_tombstones;'
    ),
    tx.getAllAsync<{ id: number; type: TransactionType; is_archived: number; updated_at: number | null }>(
      'SELECT id, type, is_archived, updated_at FROM categories;'
    ),
    tx.getAllAsync<{ id: number; created_at: number; updated_at: number | null }>(
      'SELECT id, created_at, updated_at FROM transactions;'
    ),
    tx.getAllAsync<{ id: number; category_id: number | null; updated_at: number | null }>(
      'SELECT id, category_id, updated_at FROM budgets;'
    ),
    tx.getAllAsync<{ id: number; created_at: number; updated_at: number }>(
      'SELECT id, created_at, updated_at FROM financial_goals;'
    ),
    tx.getAllAsync<{ id: number; created_at: number; updated_at: number }>(
      'SELECT id, created_at, updated_at FROM recurring_transactions;'
    ),
    tx.getAllAsync<{ id: number; updated_at: number }>('SELECT id, updated_at FROM accounts;'),
  ]);

  const tombstones = new Map<string, number>();
  for (const row of tombRows) {
    if (!isTombstoneEntityType(row.entity_type)) continue;
    const key = tombstoneKey(row.entity_type, row.entity_id);
    const prev = tombstones.get(key) ?? 0;
    if (row.deleted_at > prev) tombstones.set(key, row.deleted_at);
  }

  const categories = new Map<number, { type: TransactionType; updatedAt: number; isArchived: boolean }>();
  for (const row of catRows) {
    categories.set(row.id, {
      type: row.type,
      updatedAt: toEpochMs(row.updated_at),
      isArchived: row.is_archived === 1,
    });
  }

  const transactions = new Map<number, number>();
  for (const row of txRows) {
    transactions.set(row.id, lastChanged(row.updated_at, row.created_at));
  }

  const budgetsById = new Map<number, { categoryId: number | null; updatedAt: number }>();
  const budgetsByScope = new Map<number | null, { id: number; updatedAt: number }>();
  for (const row of budgetRows) {
    const updatedAt = toEpochMs(row.updated_at);
    const scope = row.category_id ?? null;
    budgetsById.set(row.id, { categoryId: scope, updatedAt });
    budgetsByScope.set(scope, { id: row.id, updatedAt });
  }

  const goals = new Map<number, number>();
  for (const row of goalRows) {
    goals.set(row.id, lastChanged(row.updated_at, row.created_at));
  }

  const recurring = new Map<number, number>();
  for (const row of recurringRows) {
    recurring.set(row.id, lastChanged(row.updated_at, row.created_at));
  }

  return {
    accounts: new Map(accountRows.map(row => [row.id, row.updated_at])),
    tombstones,
    categories,
    transactions,
    budgetsById,
    budgetsByScope,
    goals,
    recurring,
  };
}

/**
 * A tombstone wins when it is at least as new as the incoming record. An edit
 * strictly newer than a local tombstone resurrects the entity.
 */
function isBlockedByTombstone(
  cache: SyncStateCache,
  entityType: TombstoneEntityType,
  entityId: number,
  incomingTimestamp: number
): boolean {
  const deletedAt = cache.tombstones.get(tombstoneKey(entityType, entityId));
  return deletedAt !== undefined && deletedAt >= incomingTimestamp;
}

async function resurrectIfNewer(
  storage: SyncStorage,
  cache: SyncStateCache,
  entityType: TombstoneEntityType,
  entityId: number,
  incomingTimestamp: number
): Promise<void> {
  const key = tombstoneKey(entityType, entityId);
  const deletedAt = cache.tombstones.get(key);
  if (deletedAt !== undefined && deletedAt < incomingTimestamp) {
    await storage.clearTombstones(entityType, entityId);
    cache.tombstones.delete(key);
  }
}

/**
 * Build a delta containing every entity whose last change is newer than
 * `sinceTimestamp`, plus every tombstone recorded after it.
 */
export async function generateSyncDelta(
  db: SQLiteDatabaseLike,
  sinceTimestamp: number
): Promise<KyrosSyncDeltaV1> {
  const since = toEpochMs(sinceTimestamp);
  const storage = createSyncStorage(db);
  await storage.initialize();

  return withAtomicTransaction(db, async (tx) => {
    const snapshot = createSyncStorage(tx, { initialized: true });
    const [transactions, categories, budgets, goals, recurring, tombstones, accounts] =
      await Promise.all([
        snapshot.listChangedTransactions(since),
        snapshot.listChangedCategories(since),
        snapshot.listChangedBudgets(since),
        snapshot.listChangedGoals(since),
        snapshot.listChangedRecurring(since),
        snapshot.listTombstones(since),
        snapshot.listChangedAccounts(since),
      ]);

    return {
      version: 1,
      clientTimestamp: Math.trunc(Date.now()),
      sinceTimestamp: since,
      changes: {
        accounts,
        transactions,
        categories,
        budgets,
        goals,
        recurring,
      },
      tombstones,
    };
  });
}

async function deleteEntity(
  db: SQLiteDatabaseLike,
  storage: SyncStorage,
  cache: SyncStateCache,
  entityType: TombstoneEntityType,
  entityId: number,
  deletedAt: number,
  counts: SyncEntityCounts
): Promise<void> {
  switch (entityType) {
    case 'account': {
      const localTs = cache.accounts.get(entityId);
      if (localTs !== undefined && localTs <= deletedAt) {
        await db.runAsync('DELETE FROM accounts WHERE id = ?;', entityId);
        cache.accounts.delete(entityId); counts.deleted += 1;
      } else if (localTs !== undefined) counts.skipped += 1;
      break;
    }
    case 'transaction': {
      const localTs = cache.transactions.get(entityId);
      if (localTs !== undefined && localTs <= deletedAt) {
        await db.runAsync('DELETE FROM transactions WHERE id = ?;', entityId);
        cache.transactions.delete(entityId);
        counts.deleted += 1;
      } else if (localTs !== undefined) {
        counts.skipped += 1;
      }
      break;
    }
    case 'recurring': {
      const localTs = cache.recurring.get(entityId);
      if (localTs !== undefined && localTs <= deletedAt) {
        await db.runAsync('DELETE FROM recurring_transactions WHERE id = ?;', entityId);
        cache.recurring.delete(entityId);
        counts.deleted += 1;
      } else if (localTs !== undefined) {
        counts.skipped += 1;
      }
      break;
    }
    case 'budget': {
      const local = cache.budgetsById.get(entityId);
      if (local !== undefined && local.updatedAt <= deletedAt) {
        await db.runAsync('DELETE FROM budgets WHERE id = ?;', entityId);
        cache.budgetsById.delete(entityId);
        cache.budgetsByScope.delete(local.categoryId);
        counts.deleted += 1;
      } else if (local !== undefined) {
        counts.skipped += 1;
      }
      break;
    }
    case 'goal': {
      const localTs = cache.goals.get(entityId);
      if (localTs !== undefined && localTs <= deletedAt) {
        await db.runAsync('DELETE FROM financial_goals WHERE id = ?;', entityId);
        cache.goals.delete(entityId);
        counts.deleted += 1;
      } else if (localTs !== undefined) {
        counts.skipped += 1;
      }
      break;
    }
    case 'category': {
      const local = cache.categories.get(entityId);
      if (!local) break;
      if (local.updatedAt > deletedAt) {
        counts.skipped += 1;
        return;
      }
      // Deleting a category that still owns rows would break foreign keys, and
      // reassigning money without the user's target category is unsafe. Leave
      // it in place; the local category management flow can reassign first.
      const dependents = await db.getFirstAsync<{ has_dependents: number }>(
        `SELECT EXISTS (
           SELECT 1 FROM transactions WHERE category_id = ?
           UNION ALL SELECT 1 FROM recurring_transactions WHERE category_id = ?
           UNION ALL SELECT 1 FROM budgets WHERE category_id = ?
         ) AS has_dependents;`,
        entityId,
        entityId,
        entityId
      );
      if (dependents?.has_dependents) {
        counts.skipped += 1;
        return;
      }
      await db.runAsync('DELETE FROM categories WHERE id = ?;', entityId);
      cache.categories.delete(entityId);
      counts.deleted += 1;
      break;
    }
  }

  await storage.recordTombstone(entityType, entityId, deletedAt);
  const key = tombstoneKey(entityType, entityId);
  cache.tombstones.set(key, Math.max(cache.tombstones.get(key) ?? 0, deletedAt));
}

async function applyCategory(
  db: SQLiteDatabaseLike,
  storage: SyncStorage,
  cache: SyncStateCache,
  category: Category,
  counts: SyncEntityCounts
): Promise<void> {
  if (
    !category ||
    !isPositiveInt(category.id) ||
    (category.type !== 'income' && category.type !== 'expense') ||
    typeof category.name !== 'string' ||
    category.name.trim().length === 0 ||
    category.name.trim().length > 40
  ) {
    counts.skipped += 1;
    return;
  }
  const incomingTimestamp = toEpochMs(category.updatedAt);
  const local = cache.categories.get(category.id);
  if (local && local.updatedAt >= incomingTimestamp) {
    counts.skipped += 1;
    return;
  }
  if (isBlockedByTombstone(cache, 'category', category.id, incomingTimestamp)) {
    counts.skipped += 1;
    return;
  }

  try {
    if (local) {
      await db.runAsync(
        `UPDATE categories SET type = ?, name = ?, is_builtin = ?, is_archived = ?, updated_at = ?
         WHERE id = ?;`,
        category.type,
        category.name.trim(),
        category.isBuiltin ? 1 : 0,
        category.isArchived ? 1 : 0,
        incomingTimestamp,
        category.id
      );
      counts.updated += 1;
    } else {
      await db.runAsync(
        `INSERT INTO categories (id, type, name, is_builtin, is_archived, updated_at)
         VALUES (?, ?, ?, ?, ?, ?);`,
        category.id,
        category.type,
        category.name.trim(),
        category.isBuiltin ? 1 : 0,
        category.isArchived ? 1 : 0,
        incomingTimestamp
      );
      counts.inserted += 1;
    }
    cache.categories.set(category.id, {
      type: category.type,
      updatedAt: incomingTimestamp,
      isArchived: Boolean(category.isArchived),
    });
    await resurrectIfNewer(storage, cache, 'category', category.id, incomingTimestamp);
  } catch (error) {
    if (!isConstraintError(error)) throw error;
    counts.skipped += 1;
  }
}

async function applyAccount(db: SQLiteDatabaseLike, storage: SyncStorage, cache: SyncStateCache, account: Account, counts: SyncEntityCounts): Promise<void> {
  let normalized: ReturnType<typeof normalizeAccount>;
  try { normalized = normalizeAccount(account); } catch { counts.skipped++; return; }
  if (!isPositiveInt(account.id) || !Number.isSafeInteger(account.id) || !isPositiveInt(account.createdAt) || !isPositiveInt(account.updatedAt) || !Number.isSafeInteger(account.createdAt) || !Number.isSafeInteger(account.updatedAt)) { counts.skipped++; return; }
  const local = cache.accounts.get(account.id);
  if ((local !== undefined && local >= account.updatedAt) || isBlockedByTombstone(cache, 'account', account.id, account.updatedAt)) { counts.skipped++; return; }
  await writeAccount(db, { ...normalized, id: account.id, createdAt: account.createdAt, updatedAt: account.updatedAt });
  cache.accounts.set(account.id, account.updatedAt);
  if (local === undefined) counts.inserted++; else counts.updated++;
  await resurrectIfNewer(storage, cache, 'account', account.id, account.updatedAt);
}

async function applyTransaction(
  db: SQLiteDatabaseLike,
  storage: SyncStorage,
  cache: SyncStateCache,
  transaction: Transaction,
  counts: SyncEntityCounts
): Promise<void> {
  if (
    !transaction ||
    !isPositiveInt(transaction.id) ||
    (transaction.type !== 'income' && transaction.type !== 'expense') ||
    !isPositiveInt(transaction.amountMinor) ||
    transaction.amountMinor > MAX_AMOUNT_MINOR_UNITS ||
    !isValidDate(transaction.date) ||
    !isPositiveInt(transaction.categoryId) ||
    (transaction.accountId != null && (!isPositiveInt(transaction.accountId) || !Number.isSafeInteger(transaction.accountId))) ||
    (transaction.notes != null && typeof transaction.notes !== 'string') ||
    (transaction.description !== null &&
      transaction.description !== undefined &&
      typeof transaction.description !== 'string')
  ) {
    counts.skipped += 1;
    return;
  }

  const createdAt = toEpochMs(transaction.createdAt);
  const incomingTimestamp = lastChanged(transaction.updatedAt, createdAt);
  if (createdAt <= 0 || incomingTimestamp <= 0) {
    counts.skipped += 1;
    return;
  }

  const category = cache.categories.get(transaction.categoryId);
  if (!category || category.type !== transaction.type) {
    counts.skipped += 1;
    return;
  }

  const localTs = cache.transactions.get(transaction.id);
  if (localTs !== undefined && localTs >= incomingTimestamp) {
    counts.skipped += 1;
    return;
  }
  if (isBlockedByTombstone(cache, 'transaction', transaction.id, incomingTimestamp)) {
    counts.skipped += 1;
    return;
  }

  const description =
    typeof transaction.description === 'string' && transaction.description.trim().length > 0
      ? transaction.description.trim()
      : null;

  try {
    if (localTs !== undefined) {
      await db.runAsync(
        `UPDATE transactions
         SET type = ?, amount_minor = ?, date = ?, description = ?, category_id = ?, account_id = CASE WHEN ? THEN account_id ELSE ? END, notes = CASE WHEN ? THEN notes ELSE ? END, updated_at = ?
         WHERE id = ?;`,
        transaction.type,
        transaction.amountMinor,
        transaction.date,
        description,
        transaction.categoryId,
        transaction.accountId === undefined ? 1 : 0,
        transaction.accountId ?? null,
        transaction.notes === undefined ? 1 : 0,
        transaction.notes?.trim() || null,
        incomingTimestamp,
        transaction.id
      );
      counts.updated += 1;
    } else {
      await db.runAsync(
        `INSERT INTO transactions
           (id, type, amount_minor, date, description, created_at, category_id, updated_at, account_id, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
        transaction.id,
        transaction.type,
        transaction.amountMinor,
        transaction.date,
        description,
        createdAt,
        transaction.categoryId,
        incomingTimestamp,
        transaction.accountId ?? null,
        transaction.notes?.trim() || null
      );
      counts.inserted += 1;
    }
    cache.transactions.set(transaction.id, incomingTimestamp);
    await resurrectIfNewer(storage, cache, 'transaction', transaction.id, incomingTimestamp);
  } catch (error) {
    if (!isConstraintError(error)) throw error;
    counts.skipped += 1;
  }
}

async function applyBudget(
  db: SQLiteDatabaseLike,
  storage: SyncStorage,
  cache: SyncStateCache,
  budget: BudgetRecord,
  counts: SyncEntityCounts
): Promise<void> {
  if (
    !budget ||
    !isPositiveInt(budget.id) ||
    !isPositiveInt(budget.amountMinor) ||
    budget.amountMinor > MAX_AMOUNT_MINOR_UNITS ||
    (budget.categoryId !== null &&
      budget.categoryId !== undefined &&
      !isPositiveInt(budget.categoryId))
  ) {
    counts.skipped += 1;
    return;
  }
  const categoryId = budget.categoryId ?? null;
  const incomingTimestamp = toEpochMs(budget.updatedAt);

  if (categoryId !== null) {
    const category = cache.categories.get(categoryId);
    if (!category || category.type !== 'expense') {
      counts.skipped += 1;
      return;
    }
    if (category.isArchived && !cache.budgetsById.has(budget.id)) {
      counts.skipped += 1;
      return;
    }
  }

  const localById = cache.budgetsById.get(budget.id);
  if (localById && localById.updatedAt >= incomingTimestamp) {
    counts.skipped += 1;
    return;
  }
  if (isBlockedByTombstone(cache, 'budget', budget.id, incomingTimestamp)) {
    counts.skipped += 1;
    return;
  }

  const localForScope = localById ? undefined : cache.budgetsByScope.get(categoryId);

  if (localForScope && localForScope.updatedAt >= incomingTimestamp) {
    counts.skipped += 1;
    return;
  }

  try {
    if (localById) {
      await db.runAsync(
        'UPDATE budgets SET category_id = ?, amount_minor = ?, updated_at = ? WHERE id = ?;',
        categoryId,
        budget.amountMinor,
        incomingTimestamp,
        budget.id
      );
      if (localById.categoryId !== categoryId) {
        cache.budgetsByScope.delete(localById.categoryId);
      }
      cache.budgetsById.set(budget.id, { categoryId, updatedAt: incomingTimestamp });
      cache.budgetsByScope.set(categoryId, { id: budget.id, updatedAt: incomingTimestamp });
      counts.updated += 1;
    } else if (localForScope) {
      // A different id already owns this scope; the unique scope index means
      // the row is updated in place instead of duplicated.
      await db.runAsync(
        'UPDATE budgets SET amount_minor = ?, updated_at = ? WHERE id = ?;',
        budget.amountMinor,
        incomingTimestamp,
        localForScope.id
      );
      cache.budgetsById.set(localForScope.id, { categoryId, updatedAt: incomingTimestamp });
      cache.budgetsByScope.set(categoryId, { id: localForScope.id, updatedAt: incomingTimestamp });
      counts.updated += 1;
    } else {
      await db.runAsync(
        'INSERT INTO budgets (id, category_id, amount_minor, updated_at) VALUES (?, ?, ?, ?);',
        budget.id,
        categoryId,
        budget.amountMinor,
        incomingTimestamp
      );
      cache.budgetsById.set(budget.id, { categoryId, updatedAt: incomingTimestamp });
      cache.budgetsByScope.set(categoryId, { id: budget.id, updatedAt: incomingTimestamp });
      counts.inserted += 1;
    }
    if (!localForScope) await resurrectIfNewer(storage, cache, 'budget', budget.id, incomingTimestamp);
  } catch (error) {
    if (!isConstraintError(error)) throw error;
    counts.skipped += 1;
  }
}

async function applyGoal(
  db: SQLiteDatabaseLike,
  storage: SyncStorage,
  cache: SyncStateCache,
  goal: FinancialGoal,
  counts: SyncEntityCounts
): Promise<void> {
  if (
    !goal ||
    !isPositiveInt(goal.id) ||
    typeof goal.title !== 'string' ||
    goal.title.trim().length === 0 ||
    goal.title.trim().length > 60 ||
    !isPositiveInt(goal.targetAmountMinor) ||
    goal.targetAmountMinor > MAX_AMOUNT_MINOR_UNITS ||
    !isNonNegativeInt(goal.currentSavedMinor) ||
    goal.currentSavedMinor > MAX_AMOUNT_MINOR_UNITS ||
    (goal.targetDate !== null &&
      goal.targetDate !== undefined &&
      !isValidDate(goal.targetDate)) ||
    (goal.status !== 'active' && goal.status !== 'completed' && goal.status !== 'cancelled')
  ) {
    counts.skipped += 1;
    return;
  }

  const createdAt = toEpochMs(goal.createdAt);
  const incomingTimestamp = lastChanged(goal.updatedAt, createdAt);
  if (createdAt <= 0 || incomingTimestamp <= 0) {
    counts.skipped += 1;
    return;
  }

  const localTs = cache.goals.get(goal.id);
  if (localTs !== undefined && localTs >= incomingTimestamp) {
    counts.skipped += 1;
    return;
  }
  if (isBlockedByTombstone(cache, 'goal', goal.id, incomingTimestamp)) {
    counts.skipped += 1;
    return;
  }

  const targetDate = goal.targetDate ? goal.targetDate : null;

  try {
    if (localTs !== undefined) {
      await db.runAsync(
        `UPDATE financial_goals
         SET title = ?, target_amount_minor = ?, current_saved_minor = ?, target_date = ?, status = ?, updated_at = ?
         WHERE id = ?;`,
        goal.title.trim(),
        goal.targetAmountMinor,
        goal.currentSavedMinor,
        targetDate,
        goal.status,
        incomingTimestamp,
        goal.id
      );
      counts.updated += 1;
    } else {
      await db.runAsync(
        `INSERT INTO financial_goals
           (id, title, target_amount_minor, current_saved_minor, target_date, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?);`,
        goal.id,
        goal.title.trim(),
        goal.targetAmountMinor,
        goal.currentSavedMinor,
        targetDate,
        goal.status,
        createdAt,
        incomingTimestamp
      );
      counts.inserted += 1;
    }
    cache.goals.set(goal.id, incomingTimestamp);
    await resurrectIfNewer(storage, cache, 'goal', goal.id, incomingTimestamp);
  } catch (error) {
    if (!isConstraintError(error)) throw error;
    counts.skipped += 1;
  }
}

async function applyRecurring(
  db: SQLiteDatabaseLike,
  storage: SyncStorage,
  cache: SyncStateCache,
  recurring: RecurringTransaction,
  counts: SyncEntityCounts
): Promise<void> {
  if (
    !recurring ||
    !isPositiveInt(recurring.id) ||
    !isPositiveInt(recurring.amountMinor) ||
    recurring.amountMinor > MAX_AMOUNT_MINOR_UNITS ||
    (recurring.type !== 'income' && recurring.type !== 'expense') ||
    !isPositiveInt(recurring.categoryId) ||
    !FREQUENCIES.includes(recurring.frequency) ||
    !isValidDate(recurring.nextDueDate) ||
    (recurring.description !== null &&
      recurring.description !== undefined &&
      typeof recurring.description !== 'string')
  ) {
    counts.skipped += 1;
    return;
  }

  const createdAt = toEpochMs(recurring.createdAt);
  const incomingTimestamp = lastChanged(recurring.updatedAt, createdAt);
  if (createdAt <= 0 || incomingTimestamp <= 0) {
    counts.skipped += 1;
    return;
  }

  const category = cache.categories.get(recurring.categoryId);
  if (!category || category.type !== recurring.type) {
    counts.skipped += 1;
    return;
  }

  const localTs = cache.recurring.get(recurring.id);
  if (localTs !== undefined && localTs >= incomingTimestamp) {
    counts.skipped += 1;
    return;
  }
  if (isBlockedByTombstone(cache, 'recurring', recurring.id, incomingTimestamp)) {
    counts.skipped += 1;
    return;
  }

  const description =
    typeof recurring.description === 'string' && recurring.description.trim().length > 0
      ? recurring.description.trim()
      : null;
  const isActive = recurring.isActive !== false ? 1 : 0;

  try {
    if (localTs !== undefined) {
      await db.runAsync(
        `UPDATE recurring_transactions
         SET amount_minor = ?, type = ?, category_id = ?, description = ?, frequency = ?,
             next_due_date = ?, is_active = ?, updated_at = ?
         WHERE id = ?;`,
        recurring.amountMinor,
        recurring.type,
        recurring.categoryId,
        description,
        recurring.frequency,
        recurring.nextDueDate,
        isActive,
        incomingTimestamp,
        recurring.id
      );
      counts.updated += 1;
    } else {
      await db.runAsync(
        `INSERT INTO recurring_transactions
           (id, amount_minor, type, category_id, description, frequency, next_due_date,
            is_active, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
        recurring.id,
        recurring.amountMinor,
        recurring.type,
        recurring.categoryId,
        description,
        recurring.frequency,
        recurring.nextDueDate,
        isActive,
        createdAt,
        incomingTimestamp
      );
      counts.inserted += 1;
    }
    cache.recurring.set(recurring.id, incomingTimestamp);
    await resurrectIfNewer(storage, cache, 'recurring', recurring.id, incomingTimestamp);
  } catch (error) {
    if (!isConstraintError(error)) throw error;
    counts.skipped += 1;
  }
}

/**
 * Reconcile a delta into the local database in one atomic transaction.
 *
 * Last-write-wins per entity on `updated_at`; tombstones delete only rows whose
 * last change is not newer than the deletion; rows pointing at missing
 * categories are skipped instead of violating foreign keys. Applying the same
 * delta twice leaves the database unchanged.
 */
export async function applySyncDelta(
  db: SQLiteDatabaseLike,
  delta: KyrosSyncDeltaV1
): Promise<SyncReconciliationResult> {
  if (!delta || typeof delta !== 'object') {
    throw new Error('Invalid sync delta: expected an object.');
  }
  if (delta.version !== 1) {
    throw new Error(
      `Unsupported sync delta version: ${String((delta as { version?: unknown }).version)}.`
    );
  }
  const changes = delta.changes;
  if (!changes || typeof changes !== 'object') {
    throw new Error('Invalid sync delta: missing changes.');
  }
  for (const key of ['transactions', 'categories', 'budgets', 'goals', 'recurring'] as const) {
    if (!Array.isArray(changes[key])) {
      throw new Error(`Invalid sync delta: changes.${key} must be an array.`);
    }
  }
  if (changes.accounts !== undefined && !Array.isArray(changes.accounts)) throw new Error('Invalid sync delta: changes.accounts must be an array.');
  if (!Array.isArray(delta.tombstones)) {
    throw new Error('Invalid sync delta: tombstones must be an array.');
  }
  for (let i = 0; i < delta.tombstones.length; i++) {
    const t = delta.tombstones[i];
    if (!t || typeof t !== 'object' || !isTombstoneEntityType(t.entityType)) {
      throw new Error(
        `Invalid sync delta: tombstone at index ${i} has unknown entityType "${String((t as { entityType?: unknown } | null)?.entityType)}".`
      );
    }
  }

  const storage = createSyncStorage(db);
  await storage.initialize();

  const result: SyncReconciliationResult = {
    accounts: emptyCounts(),
    transactions: emptyCounts(),
    categories: emptyCounts(),
    budgets: emptyCounts(),
    goals: emptyCounts(),
    recurring: emptyCounts(),
    tombstonesApplied: 0,
  };

  await withAtomicTransaction(db, async (tx) => {
    // All statements in this task must use the transaction-scoped handles;
    // using the outer `db` would queue behind this very transaction.
    const txStorage = createSyncStorage(tx, { initialized: true });
    const cache = await loadSyncStateCache(tx);
    const countsByType: Record<TombstoneEntityType, SyncEntityCounts> = {
      account: result.accounts,
      transaction: result.transactions,
      category: result.categories,
      budget: result.budgets,
      goal: result.goals,
      recurring: result.recurring,
    };

    // Deletions first so entities removed in the same delta cannot leave
    // dangling foreign keys behind.
    for (const entityType of TOMBSTONE_DELETE_ORDER) {
      const counts = countsByType[entityType];
      const tombstones: TombstoneRecord[] = delta.tombstones.filter(
        (t) => t.entityType === entityType
      );
      for (const tombstone of tombstones) {
        if (!isPositiveInt(tombstone.entityId)) {
          counts.skipped += 1;
          continue;
        }
        const deletedAt = toEpochMs(tombstone.deletedAt);
        if (deletedAt <= 0) {
          counts.skipped += 1;
          continue;
        }
        const before = counts.deleted;
        await deleteEntity(tx, txStorage, cache, entityType, tombstone.entityId, deletedAt, counts);
        if (counts.deleted > before) {
          result.tombstonesApplied += 1;
        }
      }
    }

    for (const account of changes.accounts ?? []) {
      await applyAccount(tx, txStorage, cache, account, result.accounts);
    }

    // Categories before children so foreign keys resolve.
    for (const category of changes.categories) {
      await applyCategory(tx, txStorage, cache, category, result.categories);
    }
    for (const goal of changes.goals) {
      await applyGoal(tx, txStorage, cache, goal, result.goals);
    }
    for (const recurring of changes.recurring) {
      await applyRecurring(tx, txStorage, cache, recurring, result.recurring);
    }
    for (const transaction of changes.transactions) {
      await applyTransaction(tx, txStorage, cache, transaction, result.transactions);
    }
    for (const budget of changes.budgets) {
      await applyBudget(tx, txStorage, cache, budget, result.budgets);
    }
  });

  return result;
}
