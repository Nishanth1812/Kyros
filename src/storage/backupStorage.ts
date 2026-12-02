import { ACCOUNT_COLUMNS, rowToAccount, accountValues, type AccountRow } from './accountStorage';
import packageJson from '../../package.json';
import { validateBackupPayloadWithMeta } from './backupValidation';
import { BUILTIN_CATEGORIES } from './schema';
import { withAtomicTransaction } from './transaction';
import {
  BackupBudgetV2,
  BackupCategoryV2,
  BackupGoal,
  BackupRecurring,
  BackupTombstone,
  BackupTransactionV2,
  KyrosBackupV2,
  RestoreResult,
  SQLiteDatabaseLike,
  SQLiteValue,
  TransactionType,
} from './types';

interface CategoryRow {
  id: number;
  type: TransactionType;
  name: string;
  is_builtin: number;
  is_archived: number | null;
  updated_at: number | null;
}

interface TransactionRow {
  id: number;
  type: TransactionType;
  amount_minor: number;
  date: string;
  description: string | null;
  created_at: number;
  category_id: number;
  account_id: number | null;
  notes: string | null;
  updated_at: number | null;
}

interface BudgetRow {
  id: number;
  category_id: number | null;
  amount_minor: number;
  updated_at: number | null;
}

interface GoalRow {
  id: number;
  title: string;
  target_amount_minor: number;
  current_saved_minor: number;
  target_date: string | null;
  status: 'active' | 'completed' | 'cancelled';
  created_at: number;
  updated_at: number;
}

interface RecurringRow {
  id: number;
  amount_minor: number;
  type: TransactionType;
  category_id: number;
  description: string | null;
  frequency: BackupRecurring['frequency'];
  next_due_date: string;
  is_active: number;
  created_at: number;
  updated_at: number;
}

interface TombstoneRow {
  id: number;
  entity_type: BackupTombstone['entityType'];
  entity_id: number;
  deleted_at: number;
}

function effectiveTimestamp(updatedAt: number | null, createdAt: number): number {
  const updated = typeof updatedAt === 'number' ? Math.trunc(updatedAt) : 0;
  return updated > 0 ? updated : Math.trunc(createdAt);
}

/** Export every synchronized table as a `KyrosBackupV2` payload. */
export async function exportBackupData(
  db: SQLiteDatabaseLike,
  appVersion: string = packageJson.version
): Promise<KyrosBackupV2> {
  return withAtomicTransaction(db, async (db) => {
    const categoryRows = await db.getAllAsync<CategoryRow>(
      'SELECT id, type, name, is_builtin, is_archived, updated_at FROM categories ORDER BY id ASC;'
    );
    const categories: BackupCategoryV2[] = categoryRows.map((r) => ({
      id: r.id,
      type: r.type,
      name: r.name,
      isBuiltin: r.is_builtin === 1,
      isArchived: r.is_archived === 1,
      updatedAt: effectiveTimestamp(r.updated_at, 0),
    }));

    const transactionRows = await db.getAllAsync<TransactionRow>(
      `SELECT id, type, amount_minor, date, description, created_at, category_id, updated_at, account_id, notes
       FROM transactions ORDER BY id ASC;`
    );
    const transactions: BackupTransactionV2[] = transactionRows.map((r) => ({
      id: r.id,
      type: r.type,
      amountMinor: r.amount_minor,
      date: r.date,
      description: r.description,
      createdAt: r.created_at,
      categoryId: r.category_id,
      accountId: r.account_id,
      notes: r.notes,
      updatedAt: effectiveTimestamp(r.updated_at, r.created_at),
    }));

    const budgetRows = await db.getAllAsync<BudgetRow>(
      'SELECT id, category_id, amount_minor, updated_at FROM budgets ORDER BY id ASC;'
    );
    const budgets: BackupBudgetV2[] = budgetRows.map((r) => ({
      id: r.id,
      categoryId: r.category_id,
      amountMinor: r.amount_minor,
      updatedAt: effectiveTimestamp(r.updated_at, 0),
    }));

    const recurringRows = await db.getAllAsync<RecurringRow>(
      `SELECT id, amount_minor, type, category_id, description, frequency, next_due_date,
              is_active, created_at, updated_at
       FROM recurring_transactions ORDER BY id ASC;`
    );
    const recurring: BackupRecurring[] = recurringRows.map((r) => ({
      id: r.id,
      amountMinor: r.amount_minor,
      type: r.type,
      categoryId: r.category_id,
      description: r.description,
      frequency: r.frequency,
      nextDueDate: r.next_due_date,
      isActive: r.is_active === 1,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    }));

    const goalRows = await db.getAllAsync<GoalRow>(
      `SELECT id, title, target_amount_minor, current_saved_minor, target_date, status,
              created_at, updated_at
       FROM financial_goals ORDER BY id ASC;`
    );
    const goals: BackupGoal[] = goalRows.map((r) => ({
      id: r.id,
      title: r.title,
      targetAmountMinor: r.target_amount_minor,
      currentSavedMinor: r.current_saved_minor,
      targetDate: r.target_date,
      status: r.status,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    }));

    const tombstoneRows = await db.getAllAsync<TombstoneRow>(
      'SELECT id, entity_type, entity_id, deleted_at FROM deleted_tombstones ORDER BY id ASC;'
    );
    const tombstones: BackupTombstone[] = tombstoneRows.map((r) => ({
      id: r.id,
      entityType: r.entity_type,
      entityId: r.entity_id,
      deletedAt: r.deleted_at,
    }));

    const accounts = (await db.getAllAsync<AccountRow>(`SELECT ${ACCOUNT_COLUMNS} FROM accounts ORDER BY id`)).map(rowToAccount);
    return {
      meta: {
        version: 2,
        appVersion,
        exportedAt: new Date().toISOString(),
      },
      data: {
        accounts,
        categories,
        transactions,
        budgets,
        recurring,
        goals,
        tombstones,
      },
    };
  });
}

/** SQLite caps bound host parameters at 999 per statement; keep chunks well below it. */
const MAX_SQLITE_BIND_PARAMS = 800;

async function insertInChunks<T>(
  tx: SQLiteDatabaseLike,
  prefixSql: string,
  rowPlaceholder: string,
  columnsPerRow: number,
  rows: ReadonlyArray<T>,
  mapRow: (row: T) => SQLiteValue[]
): Promise<void> {
  if (rows.length === 0) return;
  const chunkSize = Math.max(1, Math.floor(MAX_SQLITE_BIND_PARAMS / columnsPerRow));
  for (let start = 0; start < rows.length; start += chunkSize) {
    const chunk = rows.slice(start, start + chunkSize);
    const placeholders = chunk.map(() => rowPlaceholder).join(', ');
    const params: SQLiteValue[] = [];
    for (const item of chunk) {
      params.push(...mapRow(item));
    }
    await tx.runAsync(`${prefixSql} VALUES ${placeholders};`, ...params);
  }
}

/**
 * Replace the local database with a V1 or V2 backup. The whole replacement is
 * one transaction, so a failure leaves the previous data untouched.
 */
export async function restoreBackupData(
  db: SQLiteDatabaseLike,
  rawBackup: unknown
): Promise<RestoreResult> {
  const { backup: validated, sourceVersion } = validateBackupPayloadWithMeta(rawBackup);
  const { categories, transactions, budgets, recurring, goals, tombstones } = validated.data;
  const accounts = validated.data.accounts ?? [];
  const now = Date.now();

  const performRestore = async (tx: SQLiteDatabaseLike) => {
    // Delete in dependent order so foreign keys stay valid.
    await tx.execAsync('DELETE FROM deleted_tombstones;');
    await tx.execAsync('DELETE FROM budgets;');
    await tx.execAsync('DELETE FROM transactions;');
    await tx.execAsync('DELETE FROM recurring_transactions;');
    await tx.execAsync('DELETE FROM financial_goals;');
    await tx.execAsync('DELETE FROM accounts;');
    await tx.execAsync('DELETE FROM categories;');

    // Insert categories with original IDs to maintain integrity.
    await insertInChunks(
      tx,
      'INSERT INTO categories (id, type, name, is_builtin, is_archived, updated_at)',
      '(?, ?, ?, ?, ?, ?)',
      6,
      categories,
      (cat) => [
        cat.id,
        cat.type,
        cat.name,
        cat.isBuiltin ? 1 : 0,
        cat.isArchived ? 1 : 0,
        cat.updatedAt > 0 ? cat.updatedAt : now,
      ]
    );

    await insertInChunks(tx, `INSERT INTO accounts (${ACCOUNT_COLUMNS})`, `(${Array(17).fill('?').join(', ')})`, 17, accounts, accountValues);

    await insertInChunks(
      tx,
      'INSERT INTO transactions (id, type, amount_minor, date, description, created_at, category_id, updated_at, account_id, notes)',
      '(?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      10,
      transactions,
      (record) => [
        record.id,
        record.type,
        record.amountMinor,
        record.date,
        record.description,
        record.createdAt,
        record.categoryId,
        record.updatedAt,
        record.accountId ?? null,
        record.notes ?? null,
      ]
    );

    await insertInChunks(
      tx,
      'INSERT INTO budgets (id, category_id, amount_minor, updated_at)',
      '(?, ?, ?, ?)',
      4,
      budgets,
      (b) => [b.id, b.categoryId, b.amountMinor, b.updatedAt > 0 ? b.updatedAt : now]
    );

    await insertInChunks(
      tx,
      'INSERT INTO recurring_transactions (id, amount_minor, type, category_id, description, frequency, next_due_date, is_active, created_at, updated_at)',
      '(?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      10,
      recurring,
      (rec) => [
        rec.id,
        rec.amountMinor,
        rec.type,
        rec.categoryId,
        rec.description,
        rec.frequency,
        rec.nextDueDate,
        rec.isActive ? 1 : 0,
        rec.createdAt,
        rec.updatedAt,
      ]
    );

    await insertInChunks(
      tx,
      'INSERT INTO financial_goals (id, title, target_amount_minor, current_saved_minor, target_date, status, created_at, updated_at)',
      '(?, ?, ?, ?, ?, ?, ?, ?)',
      8,
      goals,
      (goal) => [
        goal.id,
        goal.title,
        goal.targetAmountMinor,
        goal.currentSavedMinor,
        goal.targetDate,
        goal.status,
        goal.createdAt,
        goal.updatedAt,
      ]
    );

    await insertInChunks(
      tx,
      'INSERT INTO deleted_tombstones (id, entity_type, entity_id, deleted_at)',
      '(?, ?, ?, ?)',
      4,
      tombstones,
      (tombstone) => [
        tombstone.id,
        tombstone.entityType,
        tombstone.entityId,
        tombstone.deletedAt,
      ]
    );

    // Older backups predate editable built-in categories.
    if (sourceVersion === 1 && BUILTIN_CATEGORIES.length > 0) {
      const unionSelects = BUILTIN_CATEGORIES.map(() => 'SELECT ? AS type, ? AS name').join(' UNION ALL ');
      const seedParams: SQLiteValue[] = [now];
      for (const { type, name } of BUILTIN_CATEGORIES) {
        seedParams.push(type, name);
      }
      await tx.runAsync(
        `INSERT INTO categories (type, name, is_builtin, is_archived, updated_at)
         SELECT seed.type, seed.name, 1, 0, ?
         FROM (${unionSelects}) AS seed
         WHERE NOT EXISTS (
           SELECT 1 FROM categories c WHERE c.type = seed.type AND c.name = seed.name COLLATE NOCASE
         );`,
        ...seedParams
      );
    }
  };

  await withAtomicTransaction(db, (tx) => performRestore(tx));

  return {
    categoriesCount: categories.length,
    transactionsCount: transactions.length,
    budgetsCount: budgets.length,
    recurringCount: recurring.length,
    goalsCount: goals.length,
    tombstonesCount: tombstones.length,
  };
}
