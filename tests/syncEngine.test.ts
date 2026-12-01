import { describe, expect, it } from 'bun:test';
import { createBunSqliteAdapter } from './helpers/bunSqliteAdapter';
import { initializeSchema } from '../src/storage/schema';
import { generateSyncDelta, applySyncDelta } from '../src/storage/syncEngine';
import { createSyncStorage } from '../src/storage/syncStorage';
import type { KyrosSyncDeltaV1 } from '../src/storage/types';

describe('syncEngine (draft)', () => {
  it('reads sync status from one consistent database snapshot', async () => {
    const { db, close } = createBunSqliteAdapter();
    try {
      await initializeSchema(db);
      const storage = createSyncStorage(db);
      await storage.initialize();
      await db.runAsync('UPDATE categories SET updated_at = 0;');
      await db.runAsync('UPDATE categories SET updated_at = 1234 WHERE id = 1;');
      await db.runAsync(
        'INSERT INTO deleted_tombstones (entity_type, entity_id, deleted_at) VALUES (?, ?, ?);',
        'goal',
        999,
        2345
      );

      const info = await storage.getSyncInfo();
      expect(info).toEqual({ latestUpdatedAt: 1234, tombstoneCount: 1 });
    } finally { close(); }
  });

  it('does not overwrite a legacy category with an older incoming update', async () => {
    const { db, close } = createBunSqliteAdapter();
    try {
      await initializeSchema(db);
      await db.runAsync('UPDATE categories SET updated_at = 0 WHERE id = 1;');
      const before = await db.getFirstAsync<{ name: string; type: 'expense' | 'income' }>('SELECT name, type FROM categories WHERE id = 1;');
      const result = await applySyncDelta(db, {
        version: 1, clientTimestamp: 3000, sinceTimestamp: 0,
        changes: { transactions: [], budgets: [], goals: [], recurring: [], categories: [
          { id: 1, name: 'Remote old name', type: before!.type, isBuiltin: true, isArchived: false, updatedAt: 2000 },
        ] }, tombstones: [],
      });
      expect(result.categories.skipped).toBe(1);
      expect((await db.getFirstAsync<{ name: string }>('SELECT name FROM categories WHERE id = 1;'))?.name).toBe(before!.name);
    } finally { close(); }
  });
  it('keeps a deletion marker when a newer conflicting category cannot be saved', async () => {
    const { db, close } = createBunSqliteAdapter();
    try {
      await initializeSchema(db);
      await db.execAsync('CREATE UNIQUE INDEX test_category_names ON categories(type, name COLLATE NOCASE);');
      const storage = createSyncStorage(db);
      await storage.recordTombstone('category', 999, 2000);
      const existing = await db.getFirstAsync<{ name: string; type: 'expense' | 'income' }>(
        'SELECT name, type FROM categories LIMIT 1;'
      );
      const delta: KyrosSyncDeltaV1 = {
        version: 1, clientTimestamp: 3000, sinceTimestamp: 0,
        changes: { transactions: [], budgets: [], goals: [], recurring: [], categories: [
          { id: 999, name: existing!.name, type: existing!.type, isBuiltin: false, isArchived: false, updatedAt: 3000 },
        ] }, tombstones: [],
      };
      const result = await applySyncDelta(db, delta);
      expect(result.categories.skipped).toBe(1);
      expect((await storage.getTombstone('category', 999))?.deletedAt).toBe(2000);
    } finally { close(); }
  });
  it('rejects impossible dates in incoming records', async () => {
    const { db, close } = createBunSqliteAdapter();
    try {
      await initializeSchema(db);
      const delta: KyrosSyncDeltaV1 = {
        version: 1, clientTimestamp: 3000, sinceTimestamp: 0,
        changes: {
          transactions: [{ id: 100, type: 'expense', amountMinor: 100, date: '2026-02-30', description: null, categoryId: 8, createdAt: 1000, updatedAt: 2000 }],
          categories: [], budgets: [],
          goals: [{ id: 101, title: 'Goal', targetAmountMinor: 100, currentSavedMinor: 0, targetDate: '2026-02-29', status: 'active', createdAt: 1000, updatedAt: 2000 }],
          recurring: [{ id: 102, type: 'expense', amountMinor: 100, categoryId: 8, description: null, frequency: 'monthly', nextDueDate: '2026-02-30', isActive: true, createdAt: 1000, updatedAt: 2000 }],
        }, tombstones: [],
      };
      const result = await applySyncDelta(db, delta);
      expect(result.transactions.skipped).toBe(1);
      expect(result.goals.skipped).toBe(1);
      expect(result.recurring.skipped).toBe(1);
    } finally { close(); }
  });
  it('generate extracts entities updated after timestamp', async () => {
    const { db, close } = createBunSqliteAdapter();
    try {
      await initializeSchema(db);
      const storage = createSyncStorage(db);
      await storage.initialize();
      const now = 1000;
      await db.runAsync(
        'INSERT INTO categories (id, type, name, is_builtin, is_archived, updated_at) VALUES (?,?,?,?,?,?)',
        101, 'expense', 'Books', 0, 0, 2000
      );
      await db.runAsync(
        'INSERT INTO transactions (id, type, amount_minor, date, description, created_at, category_id, updated_at) VALUES (?,?,?,?,?,?,?,?)',
        201, 'expense', 100, '2026-01-01', 'x', 1500, 101, 1500
      );
      const delta = await generateSyncDelta(db, 1000);
      expect(delta.changes.categories.length).toBe(13);
      expect(delta.changes.transactions.length).toBe(1);
      expect(delta.sinceTimestamp).toBe(1000);
    } finally { close(); }
  });

  it('generate extracts tombstones', async () => {
    const { db, close } = createBunSqliteAdapter();
    try {
      await initializeSchema(db);
      const storage = createSyncStorage(db);
      await storage.initialize();
      await storage.recordTombstone('transaction', 5, 2000);
      const delta = await generateSyncDelta(db, 1000);
      expect(delta.tombstones.length).toBe(1);
      expect(delta.tombstones[0].entityId).toBe(5);
    } finally { close(); }
  });

  it('apply inserts new and updates newer', async () => {
    const { db, close } = createBunSqliteAdapter();
    try {
      await initializeSchema(db);
      const storage = createSyncStorage(db);
      await storage.initialize();
      // local older transaction
      await db.runAsync(
        'INSERT INTO transactions (id, type, amount_minor, date, description, created_at, category_id, updated_at) VALUES (?,?,?,?,?,?,?,?)',
        1, 'expense', 100, '2026-01-01', 'old', 1000, 8, 1000
      );
      // category 8 exists? built-in Other expense id maybe 8. Let's ensure category 8 exists.
      const delta: KyrosSyncDeltaV1 = {
        version: 1,
        clientTimestamp: 3000,
        sinceTimestamp: 0,
        changes: {
          transactions: [{ id: 1, type: 'expense', amountMinor: 200, date: '2026-01-02', description: 'new', categoryId: 8, createdAt: 1000, updatedAt: 2000 }],
          categories: [],
          budgets: [],
          goals: [],
          recurring: [],
        },
        tombstones: [],
      };
      const res = await applySyncDelta(db, delta);
      expect(res.transactions.updated).toBe(1);
      const row = await db.getFirstAsync<{ amount_minor: number }>('SELECT amount_minor FROM transactions WHERE id=1');
      expect(row?.amount_minor).toBe(200);
    } finally { close(); }
  });

  it('apply preserves local edits when local newer', async () => {
    const { db, close } = createBunSqliteAdapter();
    try {
      await initializeSchema(db);
      const storage = createSyncStorage(db);
      await storage.initialize();
      await db.runAsync(
        'INSERT INTO transactions (id, type, amount_minor, date, description, created_at, category_id, updated_at) VALUES (?,?,?,?,?,?,?,?)',
        1, 'expense', 100, '2026-01-01', 'local', 1000, 8, 5000
      );
      const delta: KyrosSyncDeltaV1 = {
        version: 1,
        clientTimestamp: 3000,
        sinceTimestamp: 0,
        changes: {
          transactions: [{ id: 1, type: 'expense', amountMinor: 200, date: '2026-01-02', description: 'remote', categoryId: 8, createdAt: 1000, updatedAt: 2000 }],
          categories: [],
          budgets: [],
          goals: [],
          recurring: [],
        },
        tombstones: [],
      };
      const res = await applySyncDelta(db, delta);
      expect(res.transactions.skipped).toBe(1);
      const row = await db.getFirstAsync<{ amount_minor: number }>('SELECT amount_minor FROM transactions WHERE id=1');
      expect(row?.amount_minor).toBe(100);
    } finally { close(); }
  });

  it('apply deletes records in tombstones', async () => {
    const { db, close } = createBunSqliteAdapter();
    try {
      await initializeSchema(db);
      const storage = createSyncStorage(db);
      await storage.initialize();
      await db.runAsync(
        'INSERT INTO transactions (id, type, amount_minor, date, description, created_at, category_id, updated_at) VALUES (?,?,?,?,?,?,?,?)',
        7, 'expense', 100, '2026-01-01', 'x', 1000, 8, 1000
      );
      const delta: KyrosSyncDeltaV1 = {
        version: 1,
        clientTimestamp: 3000,
        sinceTimestamp: 0,
        changes: { transactions: [], categories: [], budgets: [], goals: [], recurring: [] },
        tombstones: [{ id: 1, entityType: 'transaction', entityId: 7, deletedAt: 2000 }],
      };
      const res = await applySyncDelta(db, delta);
      expect(res.transactions.deleted).toBe(1);
      const rows = await db.getAllAsync('SELECT * FROM transactions WHERE id=7');
      expect(rows.length).toBe(0);
    } finally { close(); }
  });

  it('does not retain a category tombstone when dependents block deletion', async () => {
    const { db, close } = createBunSqliteAdapter();
    try {
      await initializeSchema(db);
      const storage = createSyncStorage(db);
      await storage.initialize();
      const category = await db.getFirstAsync<{ id: number }>(
        `SELECT id FROM categories WHERE type = 'expense' AND name = 'Food';`
      );
      await db.runAsync(
        `INSERT INTO transactions (type, amount_minor, date, description, created_at, category_id, updated_at)
         VALUES ('expense', 100, '2026-01-01', 'Lunch', 1000, ?, 1000);`,
        category!.id
      );
      const delta: KyrosSyncDeltaV1 = {
        version: 1,
        clientTimestamp: 3000,
        sinceTimestamp: 0,
        changes: { transactions: [], categories: [], budgets: [], goals: [], recurring: [] },
        tombstones: [{ id: 1, entityType: 'category', entityId: category!.id, deletedAt: 2000 }],
      };

      const result = await applySyncDelta(db, delta);
      expect(result.categories.skipped).toBe(1);
      expect(await storage.getTombstone('category', category!.id)).toBeNull();
    } finally { close(); }
  });

  it('idempotent apply', async () => {
    const { db, close } = createBunSqliteAdapter();
    try {
      await initializeSchema(db);
      const storage = createSyncStorage(db);
      await storage.initialize();
      const delta: KyrosSyncDeltaV1 = {
        version: 1,
        clientTimestamp: 3000,
        sinceTimestamp: 0,
        changes: {
          transactions: [{ id: 9, type: 'expense', amountMinor: 100, date: '2026-01-01', description: null, categoryId: 8, createdAt: 1000, updatedAt: 1000 }],
          categories: [],
          budgets: [],
          goals: [],
          recurring: [],
        },
        tombstones: [],
      };
      const r1 = await applySyncDelta(db, delta);
      const r2 = await applySyncDelta(db, delta);
      expect(r1.transactions.inserted).toBe(1);
      expect(r2.transactions.inserted).toBe(0);
      expect(r2.transactions.skipped).toBe(1);
    } finally { close(); }
  });

  it('does not delete a goal newer than its tombstone when updated_at is zero', async () => {
    const { db, close } = createBunSqliteAdapter();
    try {
      await initializeSchema(db);
      await db.runAsync(
        `INSERT INTO financial_goals
          (id, title, target_amount_minor, current_saved_minor, status, created_at, updated_at)
         VALUES (1, 'New goal', 10000, 0, 'active', 5000, 0);`
      );
      const delta: KyrosSyncDeltaV1 = {
        version: 1,
        clientTimestamp: 6000,
        sinceTimestamp: 0,
        changes: { transactions: [], categories: [], budgets: [], goals: [], recurring: [] },
        tombstones: [{ id: 1, entityType: 'goal', entityId: 1, deletedAt: 2000 }],
      };

      const result = await applySyncDelta(db, delta);
      expect(result.goals.skipped).toBe(1);
      const row = await db.getFirstAsync<{ title: string }>('SELECT title FROM financial_goals WHERE id = 1;');
      expect(row?.title).toBe('New goal');
    } finally { close(); }
  });

  it('keeps repeated tombstone recording idempotent', async () => {
    const { db, close } = createBunSqliteAdapter();
    try {
      const storage = createSyncStorage(db);
      await storage.initialize();
      await storage.recordTombstone('category', 101, 2000);
      const before = await storage.getTombstone('category', 101);
      await storage.recordTombstone('category', 101, 2000);
      const after = await storage.getTombstone('category', 101);
      expect(after).toEqual(before);
    } finally { close(); }
  });

  it('normalizes legacy category timestamps before generating deltas', async () => {
    const { db, close } = createBunSqliteAdapter();
    try {
      await initializeSchema(db);
      const category = await db.getFirstAsync<{ id: number }>(
        `SELECT id FROM categories WHERE type = 'expense' AND name = 'Food';`
      );
      await db.runAsync('UPDATE categories SET updated_at = 0 WHERE id = ?;', category!.id);
      const delta = await generateSyncDelta(db, 0);
      expect(delta.changes.categories.some((item) => item.id === category!.id && item.updatedAt > 0)).toBe(true);
    } finally { close(); }
  });

  it('rejects tombstones with unknown entityType instead of ignoring them', async () => {
    const { db, close } = createBunSqliteAdapter();
    try {
      await initializeSchema(db);
      const delta = {
        version: 1,
        clientTimestamp: 3000,
        sinceTimestamp: 0,
        changes: { transactions: [], categories: [], budgets: [], goals: [], recurring: [] },
        tombstones: [{ id: 1, entityType: 'transactions', entityId: 7, deletedAt: 2000 }],
      } as unknown as KyrosSyncDeltaV1;
      await expect(applySyncDelta(db, delta)).rejects.toThrow(/unknown entityType/i);
    } finally { close(); }
  });
  it('rejects a new synced budget on an archived category', async () => {
    const { db, close } = createBunSqliteAdapter();
    try {
      await initializeSchema(db);
      const expense = await db.getFirstAsync<{ id: number }>(
        "SELECT id FROM categories WHERE type = 'expense' LIMIT 1;"
      );
      await db.runAsync('UPDATE categories SET is_archived = 1 WHERE id = ?;', expense!.id);
      const result = await applySyncDelta(db, {
        version: 1, clientTimestamp: 3000, sinceTimestamp: 0,
        changes: { transactions: [], categories: [], goals: [], recurring: [], budgets: [
          { id: 77, categoryId: expense!.id, amountMinor: 5000, updatedAt: 3000 },
        ] }, tombstones: [],
      });
      expect(result.budgets.skipped).toBe(1);
      expect(await db.getFirstAsync<{ id: number }>('SELECT id FROM budgets WHERE id = 77;')).toBeNull();
    } finally { close(); }
  });
});
