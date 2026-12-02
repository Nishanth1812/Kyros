import { createInitGuard } from './initGuard';
import { initializeSchema } from './schema';
import {
  NewTransactionInput,
  SQLiteDatabaseLike,
  Transaction,
  TransactionStorage,
  TransactionType,
  TransactionValidationError,
} from './types';
import { assertValidCategoryId, validateTransactionInput } from './validation';
import { createSyncStorage, withAtomicTransaction } from './syncStorage';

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
  updated_at: number;
}

const TRANSACTION_COLUMNS =
  'id, type, amount_minor, date, description, created_at, category_id, updated_at, account_id, notes';

function rowToTransaction(row: TransactionRow): Transaction {
  return {
    id: row.id,
    type: row.type,
    amountMinor: row.amount_minor,
    date: row.date,
    description: row.description ?? null,
    categoryId: row.category_id,
    accountId: row.account_id,
    notes: row.notes,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/**
 * A transaction's category must exist and belong to the same type as the
 * transaction. This is checked before any write so a rejected write cannot
 * mutate the row.
 */
async function assertCategoryMatches(
  db: SQLiteDatabaseLike,
  type: TransactionType,
  categoryId: number
): Promise<void> {
  const category = await db.getFirstAsync<{ id: number; type: TransactionType }>(
    'SELECT id, type FROM categories WHERE id = ?;',
    categoryId
  );
  if (!category) {
    throw new TransactionValidationError([
      { field: 'categoryId', message: 'Category does not exist.' },
    ]);
  }
  if (category.type !== type) {
    throw new TransactionValidationError([
      {
        field: 'categoryId',
        message: 'Category does not match the transaction type.',
      },
    ]);
  }
}

function validateNotes(value: unknown): string | null {
  if (value == null) return null;
  if (typeof value !== 'string') throw new TransactionValidationError([{ field: 'notes', message: 'Notes must be a string.' }]);
  return value.trim() || null;
}

async function validateAccount(db: SQLiteDatabaseLike, value: unknown): Promise<number | null> {
  if (value == null) return null;
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value <= 0 || !(await db.getFirstAsync('SELECT id FROM accounts WHERE id = ?', value))) {
    throw new TransactionValidationError([{ field: 'accountId', message: 'Account does not exist or is invalid.' }]);
  }
  return value;
}

export function createTransactionStorage(db: SQLiteDatabaseLike): TransactionStorage {
  const syncStorage = createSyncStorage(db);
  const ensureInitialized = createInitGuard(() => initializeSchema(db));

  async function selectTransaction(id: number, connection: SQLiteDatabaseLike = db): Promise<Transaction | null> {
    if (!Number.isInteger(id) || id <= 0) return null;
    const row = await connection.getFirstAsync<TransactionRow>(
      `SELECT ${TRANSACTION_COLUMNS} FROM transactions WHERE id = ?;`,
      id
    );
    return row ? rowToTransaction(row) : null;
  }

  return {
    async initialize(): Promise<void> {
      await ensureInitialized();
    },

    async addTransaction(input: NewTransactionInput): Promise<Transaction> {
      await ensureInitialized();

      const validation = validateTransactionInput(input);
      if (!validation.ok || !validation.value) {
        throw new TransactionValidationError(validation.errors);
      }

      const { type, amountMinor, date, description } = validation.value;
      const categoryId = assertValidCategoryId(input.categoryId);
      return withAtomicTransaction(db, async (tx) => {
        await assertCategoryMatches(tx, type, categoryId);

        const accountId = await validateAccount(tx, input.accountId);
        const notes = validateNotes(input.notes);
        const createdAt = Date.now();
        const result = await tx.runAsync(
          `INSERT INTO transactions
             (type, amount_minor, date, description, category_id, created_at, updated_at, account_id, notes)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?);`,
          type,
          amountMinor,
          date,
          description,
          categoryId,
          createdAt,
          createdAt,
          accountId,
          notes
        );

        return {
          id: result.lastInsertRowId,
          type,
          amountMinor,
          date,
          description,
          categoryId,
          accountId,
          notes,
          createdAt,
          updatedAt: createdAt,
        };
      });
    },

    async updateTransaction(
      id: number,
      input: NewTransactionInput
    ): Promise<Transaction> {
      await ensureInitialized();

      const validation = validateTransactionInput(input);
      if (!validation.ok || !validation.value) {
        throw new TransactionValidationError(validation.errors);
      }

      const { type, amountMinor, date, description } = validation.value;
      const categoryId = assertValidCategoryId(input.categoryId);
      return withAtomicTransaction(db, async (tx) => {
        await assertCategoryMatches(tx, type, categoryId);

        const existing = await selectTransaction(id, tx);
        if (!existing) {
          throw new Error(`Transaction ${id} does not exist.`);
        }

        const accountId = input.accountId === undefined ? existing.accountId ?? null : await validateAccount(tx, input.accountId);
        const notes = input.notes === undefined ? existing.notes ?? null : validateNotes(input.notes);
        const updatedAt = Math.max(Date.now(), (existing.updatedAt ?? existing.createdAt) + 1);
        await tx.runAsync(
          `UPDATE transactions
           SET type = ?, amount_minor = ?, date = ?, description = ?, category_id = ?, account_id = ?, notes = ?, updated_at = ?
           WHERE id = ?;`,
          type,
          amountMinor,
          date,
          description,
          categoryId,
          accountId,
          notes,
          updatedAt,
          id
        );

        // Identity and creation time are immutable; only the displayed fields
        // (including ordering by date) change.
        return {
          id: existing.id,
          type,
          amountMinor,
          date,
          description,
          categoryId,
          accountId,
          notes,
          createdAt: existing.createdAt,
          updatedAt,
        };
      });
    },

    async deleteTransaction(id: number): Promise<void> {
      await ensureInitialized();
      if (!Number.isInteger(id) || id <= 0) return;
      await syncStorage.initialize();
      await withAtomicTransaction(db, async (tx) => {
        const row = await tx.getFirstAsync<TransactionRow>(
          `SELECT ${TRANSACTION_COLUMNS} FROM transactions WHERE id = ?;`,
          id
        );
        const existing = row ? rowToTransaction(row) : null;
        if (!existing) return;
        const deletedAt = Math.max(Date.now(), (existing.updatedAt ?? existing.createdAt) + 1);
        const txSyncStorage = createSyncStorage(tx, { initialized: true });
        await txSyncStorage.recordTombstone('transaction', id, deletedAt);
        await tx.runAsync('DELETE FROM transactions WHERE id = ?;', id);
      });
    },

    async listTransactions(): Promise<Transaction[]> {
      await ensureInitialized();
      const rows = await db.getAllAsync<TransactionRow>(
        `SELECT ${TRANSACTION_COLUMNS}
         FROM transactions
         ORDER BY date DESC, created_at DESC, id DESC;`
      );
      return rows.map(rowToTransaction);
    },

    async getTransactionById(id: number): Promise<Transaction | null> {
      await ensureInitialized();
      return selectTransaction(id);
    },
  };
}
