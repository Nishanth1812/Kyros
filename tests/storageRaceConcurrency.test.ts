import { describe, expect, test } from 'bun:test';
import { createBunSqliteAdapter } from './helpers/bunSqliteAdapter';
import { createSerializedDatabase } from '../src/storage/transaction';
import { createCategoryStorage } from '../src/storage/categoryStorage';
import { createGoalStorage } from '../src/storage/goalStorage';
import { createRecurringStorage } from '../src/storage/recurringStorage';
import { createSettingsStorage } from '../src/storage/settingsStorage';
import { CategoryValidationError } from '../src/storage/types';

/**
 * These tests run storages over the same connection shape production uses:
 * createSerializedDatabase around a real bun:sqlite database. Each read of a
 * row that is later written back must share one transaction with the write;
 * otherwise a competing operation queued between the two statements silently
 * loses one of the two effects. A deadlock (using the outer `db` inside a
 * transaction task) shows up here as a timeout rather than a hang.
 */
function setup() {
  const { db: sqlite, close } = createBunSqliteAdapter(':memory:');
  return { db: createSerializedDatabase(sqlite), close };
}

describe('concurrent storage updates over the serialized connection', () => {
  test('goal contribution and edit both survive the race', async () => {
    const { db, close } = setup();
    try {
      const storage = createGoalStorage(db);
      await storage.initialize();
      const goal = await storage.addGoal({ title: 'Original', targetAmountMinor: 1000 });

      const [edited] = await Promise.all([
        storage.updateGoal(goal.id, { title: 'Edited' }),
        storage.contributeToGoal(goal.id, 100),
      ]);

      const final = (await storage.listGoals())[0];
      expect(edited.title).toBe('Edited');
      expect(final.title).toBe('Edited');
      expect(final.currentSavedMinor).toBe(100);
    } finally {
      close();
    }
  }, 5000);

  test('recurring edit does not revert a concurrent apply', async () => {
    const { db, close } = setup();
    try {
      const storage = createRecurringStorage(db);
      await storage.initialize();
      const recurring = await storage.addRecurring({
        type: 'expense', amountMinor: 100, categoryId: 1,
        frequency: 'monthly', nextDueDate: '2026-01-01',
      });

      await Promise.all([
        storage.updateRecurring(recurring.id, { description: 'edited' }),
        storage.applyRecurring(recurring.id),
      ]);

      const final = (await storage.listRecurring())[0];
      expect(final.description).toBe('edited');
      expect(final.nextDueDate).toBe('2026-02-01');
      const applied = await db.getAllAsync<{ id: number }>('SELECT id FROM transactions;');
      expect(applied).toHaveLength(1);
    } finally {
      close();
    }
  }, 5000);

  test('recurring toggle does not revert a concurrent apply', async () => {
    const { db, close } = setup();
    try {
      const storage = createRecurringStorage(db);
      await storage.initialize();
      const recurring = await storage.addRecurring({
        type: 'income', amountMinor: 100, categoryId: 9,
        frequency: 'monthly', nextDueDate: '2026-01-01',
      });

      await Promise.all([
        storage.toggleRecurringActive(recurring.id, false),
        storage.applyRecurring(recurring.id),
      ]);

      const final = (await storage.listRecurring())[0];
      expect(final.isActive).toBe(false);
      expect(final.nextDueDate).toBe('2026-02-01');
    } finally {
      close();
    }
  }, 5000);

  test('category rename and archive both take effect', async () => {
    const { db, close } = setup();
    try {
      const storage = createCategoryStorage(db);
      await storage.initialize();
      const category = await storage.createCategory({ type: 'expense', name: 'Original' });

      const [renamed, archived] = await Promise.all([
        storage.renameCategory(category.id, 'Renamed'),
        storage.archiveCategory(category.id, true),
      ]);

      const final = (await storage.listCategories('expense', true)).find(
        (entry) => entry.id === category.id
      )!;
      expect(final.name).toBe('Renamed');
      expect(final.isArchived).toBe(true);
      // Both writes must be one atomic unit each: whichever committed second
      // saw the first one's change. Without transactions both snapshots were
      // taken before either write, so neither result reflects a real ordering.
      expect(
        renamed.isArchived === final.isArchived || archived.name === final.name
      ).toBe(true);
    } finally {
      close();
    }
  }, 5000);

  test('concurrent duplicate category creates keep one row and a validation error', async () => {
    const { db, close } = setup();
    try {
      const storage = createCategoryStorage(db);
      await storage.initialize();

      const results = await Promise.allSettled([
        storage.createCategory({ type: 'expense', name: 'Duplicate' }),
        storage.createCategory({ type: 'expense', name: 'Duplicate' }),
      ]);

      expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
      const rejected = results.find((result) => result.status === 'rejected');
      expect(rejected?.status).toBe('rejected');
      if (rejected?.status === 'rejected') {
        expect(rejected.reason).toBeInstanceOf(CategoryValidationError);
      }
      const created = await storage.listCategories('expense');
      expect(created.filter((category) => category.name === 'Duplicate')).toHaveLength(1);
    } finally {
      close();
    }
  }, 5000);

  test('concurrent first-time settings writes never collide', async () => {
    const { db, close } = setup();
    try {
      const storage = createSettingsStorage(db);
      await storage.initialize();

      await Promise.all([
        storage.setSetting('themeMode', 'dark'),
        storage.setSetting('themeMode', 'light'),
      ]);

      expect(['dark', 'light']).toContain(await storage.getSetting('themeMode'));
    } finally {
      close();
    }
  }, 5000);

  test('adding a recurring item and deleting its category stay ordered', async () => {
    const { db, close } = setup();
    try {
      const categories = createCategoryStorage(db);
      const recurring = createRecurringStorage(db);
      await categories.initialize();
      await recurring.initialize();
      const source = await categories.createCategory({ type: 'expense', name: 'Recurring source' });
      const target = await categories.createCategory({ type: 'expense', name: 'Recurring target' });

      const [added] = await Promise.all([
        recurring.addRecurring({
          type: 'expense', amountMinor: 100, categoryId: source.id,
          frequency: 'monthly', nextDueDate: '2026-01-01',
        }),
        categories.deleteCategoryWithReassignment(source.id, target.id),
      ]);

      const saved = (await recurring.listRecurring())[0];
      expect(added.categoryId).toBe(source.id);
      expect(saved.categoryId).toBe(target.id);
    } finally {
      close();
    }
  }, 5000);
});
