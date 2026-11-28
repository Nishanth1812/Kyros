import { describe, expect, test } from 'bun:test';
import { createBunSqliteAdapter } from './helpers/bunSqliteAdapter';
import {
  createSerializedDatabase,
  withAtomicTransaction,
} from '../src/storage/transaction';
import { createTransactionStorage } from '../src/storage/transactionStorage';
import { createBudgetStorage } from '../src/storage/budgetStorage';
import { createCategoryStorage } from '../src/storage/categoryStorage';
import { createGoalStorage } from '../src/storage/goalStorage';
import { createRecurringStorage } from '../src/storage/recurringStorage';
import { initializeSchema } from '../src/storage/schema';
import { exportBackupData, restoreBackupData } from '../src/storage/backupStorage';
import { applySyncDelta, generateSyncDelta } from '../src/storage/syncEngine';
import type { KyrosSyncDeltaV1, SQLiteDatabaseLike } from '../src/storage/types';

/**
 * A controllable stand-in for the Android native module: every operation is
 * serialised by the harness, and a `pause(sql)` gate lets a test hold an
 * operation open so unrelated calls can be attempted during the gap.
 */
function createControlledRaw() {
  const ops: string[] = [];
  const pauses = new Map<string, Promise<void>>();

  const step = async (sql: string) => {
    ops.push(sql);
    const pause = pauses.get(sql);
    if (pause) await pause;
  };

  const raw: SQLiteDatabaseLike = {
    async execAsync(sql) {
      await step(sql);
    },
    async runAsync(sql) {
      await step(sql);
      return { lastInsertRowId: 0, changes: 0 };
    },
    async getAllAsync(sql) {
      await step(sql);
      return [];
    },
    async getFirstAsync(sql) {
      await step(sql);
      return null;
    },
  };

  function pause(sql: string): { wait: Promise<void>; release: () => void } {
    let release!: () => void;
    const wait = new Promise<void>((resolve) => {
      release = resolve;
    });
    pauses.set(sql, wait);
    return { wait, release };
  }

  return { raw, ops, pause };
}

describe('shared SQLite transaction isolation', () => {
  test('stops using the connection if rollback fails', async () => {
    const { raw, ops } = createControlledRaw();
    const exec = raw.execAsync;
    raw.execAsync = async (sql) => {
      if (sql === 'ROLLBACK;') throw new Error('rollback failed');
      await exec(sql);
    };
    const db = createSerializedDatabase(raw);
    await expect(withAtomicTransaction(db, async () => { throw new Error('write failed'); })).rejects.toThrow('write failed');
    await expect(db.runAsync('OUTSIDER:write')).rejects.toThrow();
    expect(ops).not.toContain('OUTSIDER:write');
  });
  test('unrelated reads and writes cannot join an open transaction window', async () => {
    const { raw, ops, pause } = createControlledRaw();
    const db = createSerializedDatabase(raw);

    const gap = pause('TX:first-write');
    const transaction = withAtomicTransaction(db, async (tx) => {
      await tx.runAsync('TX:first-write');
      await gap.wait;
      await tx.runAsync('TX:second-write');
    });

    // These are issued by unrelated storages while the transaction is parked
    // at an async gap. They must not execute until COMMIT has completed.
    const outsiderWrite = db.runAsync('OUTSIDER:write');
    const outsiderRead = db.getAllAsync('OUTSIDER:read');
    gap.release();
    await transaction;
    await outsiderWrite;
    await outsiderRead;

    expect(ops).toEqual([
      'BEGIN;',
      'TX:first-write',
      'TX:second-write',
      'COMMIT;',
      'OUTSIDER:write',
      'OUTSIDER:read',
    ]);
  });

  test('a failed transaction rolls back only its own writes', async () => {
    const { db: sqlite, close } = createBunSqliteAdapter(':memory:');
    const db = createSerializedDatabase(sqlite);
    try {
      await db.execAsync('CREATE TABLE items (v TEXT);');
      await db.runAsync("INSERT INTO items (v) VALUES ('before');");

      await expect(
        withAtomicTransaction(db, async (tx) => {
          await tx.runAsync("INSERT INTO items (v) VALUES ('doomed-1');");
          await tx.runAsync("INSERT INTO items (v) VALUES ('doomed-2');");
          throw new Error('abort');
        })
      ).rejects.toThrow('abort');

      await db.runAsync("INSERT INTO items (v) VALUES ('after');");
      const rows = await db.getAllAsync<{ v: string }>('SELECT v FROM items ORDER BY rowid;');
      expect(rows.map((row) => row.v)).toEqual(['before', 'after']);
    } finally {
      close();
    }
  });

  test('nested transactions run inline without a second BEGIN', async () => {
    const { raw, ops } = createControlledRaw();
    const db = createSerializedDatabase(raw);

    await withAtomicTransaction(db, async (tx) => {
      await tx.runAsync('OUTER:write');
      await withAtomicTransaction(tx, async (inner) => {
        await inner.runAsync('INNER:write');
      });
      await tx.runAsync('OUTER:last');
    });

    expect(ops.filter((op) => op === 'BEGIN;')).toHaveLength(1);
    expect(ops.filter((op) => op === 'COMMIT;')).toHaveLength(1);
    expect(ops).toEqual([
      'BEGIN;',
      'OUTER:write',
      'INNER:write',
      'OUTER:last',
      'COMMIT;',
    ]);
  });

  test('concurrent transactions are serialized rather than nested', async () => {
    const { raw, ops, pause } = createControlledRaw();
    const db = createSerializedDatabase(raw);

    const gap = pause('FIRST:write');
    const first = withAtomicTransaction(db, async (tx) => {
      await tx.runAsync('FIRST:write');
      await gap.wait;
      await tx.runAsync('FIRST:last');
    });
    const second = withAtomicTransaction(db, async (tx) => {
      await tx.runAsync('SECOND:write');
    });

    gap.release();
    await first;
    await second;

    expect(ops).toEqual([
      'BEGIN;',
      'FIRST:write',
      'FIRST:last',
      'COMMIT;',
      'BEGIN;',
      'SECOND:write',
      'COMMIT;',
    ]);
  });

  test('an outsider transaction cannot start inside another transaction', async () => {
    const { raw, ops, pause } = createControlledRaw();
    const db = createSerializedDatabase(raw);

    const gap = pause('OPEN:write');
    const open = withAtomicTransaction(db, async (tx) => {
      await tx.runAsync('OPEN:write');
      await gap.wait;
    });
    const outsider = withAtomicTransaction(db, async (tx) => {
      await tx.runAsync('OUTSIDER:write');
    });

    gap.release();
    await open;
    await outsider;

    expect(ops.filter((op) => op === 'BEGIN;')).toHaveLength(2);
    expect(ops.indexOf('BEGIN;', ops.indexOf('BEGIN;') + 1)).toBeGreaterThan(
      ops.indexOf('COMMIT;')
    );
  });
});

/** These exercise the production wiring: storages over a serialized connection. */
describe('transaction isolation through real storages', () => {
  test('concurrent saves to the same budget scope both succeed', async () => {
    const { db: sqlite, close } = createBunSqliteAdapter(':memory:');
    const db = createSerializedDatabase(sqlite);
    try {
      const storage = createBudgetStorage(db);
      await storage.initialize();
      const saved = await Promise.all([
        storage.saveBudget({ categoryId: null, amountMinor: 100 }),
        storage.saveBudget({ categoryId: null, amountMinor: 200 }),
      ]);
      expect(saved[0].id).toBe(saved[1].id);
      expect((await storage.listBudgets())[0].amountMinor).toBe(200);
    } finally { close(); }
  });

  test('concurrent transaction edits advance the update timestamp', async () => {
    const { db: sqlite, close } = createBunSqliteAdapter(':memory:');
    const db = createSerializedDatabase(sqlite);
    try {
      const storage = createTransactionStorage(db);
      const input = { type: 'expense' as const, amountMinor: 100, date: '2026-01-01', categoryId: 1 };
      const created = await storage.addTransaction(input);
      const results = await Promise.all([
        storage.updateTransaction(created.id, { ...input, amountMinor: 200 }),
        storage.updateTransaction(created.id, { ...input, amountMinor: 300 }),
      ]);
      expect(results[1].updatedAt!).toBeGreaterThan(results[0].updatedAt!);
      expect((await storage.getTransactionById(created.id))?.amountMinor).toBe(300);
    } finally { close(); }
  });
  test('category reassignment checks its target inside the transaction', async () => {
    const { db: sqlite, close } = createBunSqliteAdapter(':memory:');
    let reached!: () => void;
    const readReached = new Promise<void>((resolve) => { reached = resolve; });
    let release!: () => void;
    const gap = new Promise<void>((resolve) => { release = resolve; });
    let targetId = 0;
    const operations: string[] = [];
    const raw: SQLiteDatabaseLike = {
      execAsync: (sql) => { operations.push(sql); return sqlite.execAsync(sql); },
      runAsync: (sql, ...params) => sqlite.runAsync(sql, ...params),
      getAllAsync: (sql, ...params) => sqlite.getAllAsync(sql, ...params),
      getFirstAsync: async (sql, ...params) => {
        const row = await sqlite.getFirstAsync(sql, ...params);
        if (targetId && sql.includes('FROM categories WHERE id = ?') && params[0] === targetId) {
          operations.push('target-read');
          targetId = 0;
          reached();
          await gap;
        }
        return row;
      },
    };
    const db = createSerializedDatabase(raw);
    try {
      const storage = createCategoryStorage(db);
      const source = await storage.createCategory({ type: 'expense', name: 'Source' });
      const target = await storage.createCategory({ type: 'expense', name: 'Target' });
      targetId = target.id;
      operations.length = 0;
      const deletion = storage.deleteCategoryWithReassignment(source.id, target.id);
      await readReached;
      const archive = db.runAsync('UPDATE categories SET is_archived = 1 WHERE id = ?;', target.id);
      release();
      await Promise.all([deletion, archive]);
      expect(operations.indexOf('BEGIN;')).toBeLessThan(operations.indexOf('target-read'));
      expect((await storage.listCategories('expense', true)).find((category) => category.id === source.id)).toBeUndefined();
      expect((await storage.listCategories('expense', true)).find((category) => category.id === target.id)?.isArchived).toBe(true);
    } finally { close(); }
  });
  test('sync delta reads one snapshot when a category changes mid-export', async () => {
    const { db: sqlite, close } = createBunSqliteAdapter(':memory:');
    let reached!: () => void;
    const readReached = new Promise<void>((resolve) => { reached = resolve; });
    let release!: () => void;
    const gap = new Promise<void>((resolve) => { release = resolve; });
    const raw: SQLiteDatabaseLike = {
      execAsync: (sql) => sqlite.execAsync(sql),
      runAsync: (sql, ...params) => sqlite.runAsync(sql, ...params),
      getFirstAsync: (sql, ...params) => sqlite.getFirstAsync(sql, ...params),
      getAllAsync: async (sql, ...params) => {
        const rows = await sqlite.getAllAsync(sql, ...params);
        if (sql.includes('FROM transactions') && sql.includes('updated_at')) { reached(); await gap; }
        return rows;
      },
    };
    const db = createSerializedDatabase(raw);
    try {
      await initializeSchema(db);
      const deltaPromise = generateSyncDelta(db, 0);
      await readReached;
      const write = db.runAsync("INSERT INTO categories (id, type, name, is_builtin, is_archived, updated_at) VALUES (999, 'expense', 'New', 0, 0, 1000);");
      release();
      const delta = await deltaPromise;
      await write;
      expect(delta.changes.categories.some((category) => category.id === 999)).toBe(false);
    } finally { close(); }
  });
  test('backup reads a consistent snapshot when a write arrives mid-export', async () => {
    const { db: sqlite, close } = createBunSqliteAdapter(':memory:');
    let reached!: () => void;
    const readReached = new Promise<void>((resolve) => { reached = resolve; });
    let release!: () => void;
    const gap = new Promise<void>((resolve) => { release = resolve; });
    const raw: SQLiteDatabaseLike = {
      execAsync: (sql) => sqlite.execAsync(sql),
      runAsync: (sql, ...params) => sqlite.runAsync(sql, ...params),
      getFirstAsync: (sql, ...params) => sqlite.getFirstAsync(sql, ...params),
      getAllAsync: async (sql, ...params) => {
        const rows = await sqlite.getAllAsync(sql, ...params);
        if (sql.includes('FROM categories ORDER BY')) { reached(); await gap; }
        return rows;
      },
    };
    const db = createSerializedDatabase(raw);
    try {
      await initializeSchema(db);
      const backupPromise = exportBackupData(db);
      await readReached;
      const write = db.runAsync("INSERT INTO transactions (type, amount_minor, date, description, created_at, category_id, updated_at) VALUES ('expense', 100, '2026-01-01', NULL, 1, 1, 1);");
      release();
      const backup = await backupPromise;
      await write;
      expect(backup.data.transactions).toHaveLength(0);
      expect(await db.getAllAsync('SELECT id FROM transactions;')).toHaveLength(1);
    } finally { close(); }
  });
  test('concurrent recurring applications advance from distinct due dates', async () => {
    const { db: sqlite, close } = createBunSqliteAdapter(':memory:');
    const db = createSerializedDatabase(sqlite);
    try {
      const storage = createRecurringStorage(db);
      const recurring = await storage.addRecurring({ type: 'expense', amountMinor: 100,
        categoryId: 1, frequency: 'monthly', nextDueDate: '2026-01-01' });
      const results = await Promise.all([storage.applyRecurring(recurring.id), storage.applyRecurring(recurring.id)]);
      expect(results.map((result) => result.transaction.date)).toEqual(['2026-01-01', '2026-02-01']);
      expect((await storage.listRecurring())[0].nextDueDate).toBe('2026-03-01');
    } finally { close(); }
  });
  test('an unrelated write cannot enter a storage transaction gap', async () => {
    const { db: sqlite, close } = createBunSqliteAdapter(':memory:');
    let reached!: () => void;
    const reachedGate = new Promise<void>((resolve) => { reached = resolve; });
    let release!: () => void;
    const gap = new Promise<void>((resolve) => { release = resolve; });

    const wrappedRaw: SQLiteDatabaseLike = {
      execAsync: (source) => sqlite.execAsync(source),
      runAsync: (source, ...params) => sqlite.runAsync(source, ...params),
      getAllAsync: (source, ...params) => sqlite.getAllAsync(source, ...params),
      getFirstAsync: async (source, ...params) => {
        const row = await sqlite.getFirstAsync(source, ...params);
        if (source.includes('FROM transactions WHERE id = ?')) {
          reached();
          await gap;
        }
        return row;
      },
    };
    const db = createSerializedDatabase(wrappedRaw);
    try {
      const storage = createTransactionStorage(db);
      await storage.initialize();
      const categoryId = (await db.getFirstAsync<{ id: number }>(
        'SELECT id FROM categories WHERE type = ? LIMIT 1;', 'expense'
      ))!.id;
      const created = await storage.addTransaction({
        type: 'expense', amountMinor: 100, date: '2026-01-01', categoryId,
      });

      const deletion = storage.deleteTransaction(created.id);
      await reachedGate; // transaction is open and parked at its first read
      const outsider = db.runAsync('CREATE TABLE outsider_marker (v TEXT);');
      release();
      await deletion;
      await outsider;

      const markers = await db.getAllAsync<{ name: string }>(
        "SELECT name FROM sqlite_master WHERE name = 'outsider_marker';"
      );
      expect(markers).toHaveLength(1);
      expect(await storage.getTransactionById(created.id)).toBeNull();
    } finally {
      close();
    }
  }, 5000);

  test('every storage transaction path completes without deadlocking the gate', async () => {
    const { db: sqlite, close } = createBunSqliteAdapter(':memory:');
    const db = createSerializedDatabase(sqlite);
    try {
      await initializeSchema(db);

      const categoryStorage = createCategoryStorage(db);
      const target = await categoryStorage.createCategory({ type: 'expense', name: 'Target' });
      const source = await categoryStorage.createCategory({ type: 'expense', name: 'Source' });
      await categoryStorage.deleteCategoryWithReassignment(source.id, target.id);

      const budgetStorage = createBudgetStorage(db);
      const budget = await budgetStorage.saveBudget({ categoryId: null, amountMinor: 1000 });
      await budgetStorage.deleteBudget(budget.id);

      const goalStorage = createGoalStorage(db);
      const goal = await goalStorage.addGoal({ title: 'Goal', targetAmountMinor: 100 });
      await goalStorage.deleteGoal(goal.id);

      const recurringStorage = createRecurringStorage(db);
      const recurring = await recurringStorage.addRecurring({
        type: 'expense', amountMinor: 100, categoryId: target.id,
        frequency: 'monthly', nextDueDate: '2026-01-01',
      });
      await recurringStorage.deleteRecurring(recurring.id);
      await recurringStorage.applyRecurring(
        (await recurringStorage.addRecurring({
          type: 'expense', amountMinor: 100, categoryId: target.id,
          frequency: 'monthly', nextDueDate: '2026-01-01',
        })).id
      );

      const delta: KyrosSyncDeltaV1 = {
        version: 1, clientTimestamp: 3000, sinceTimestamp: 0,
        changes: {
          transactions: [],
          categories: [{ id: 900, type: 'expense', name: 'Synced', isBuiltin: false, isArchived: false, updatedAt: 3000 }],
          budgets: [], goals: [], recurring: [],
        },
        tombstones: [],
      };
      await applySyncDelta(db, delta);

      const backup = await exportBackupData(db);
      const result = await restoreBackupData(db, backup);
      expect(result.categoriesCount).toBe(backup.data.categories.length);
    } finally {
      close();
    }
  }, 5000);
});
