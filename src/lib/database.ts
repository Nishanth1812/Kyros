import { NativeModules } from 'react-native';

import {
  createAccountStorage,
  createBudgetStorage,
  createCategoryStorage,
  createGoalStorage,
  createRecurringStorage,
  createSyncStorage,
  createTransactionStorage,
  type AccountStorage,
  type BudgetStorage,
  type CategoryStorage,
  type GoalStorage,
  type RecurringStorage,
  type SyncStorage,
  type TransactionStorage,
} from '../storage';
import { createSerializedDatabase } from '../storage/transaction';
import type { SQLiteDatabaseLike, SQLiteValue } from '../storage/types';

const DATABASE_NAME = 'kyros.sqlite';

interface NativeSQLiteModule {
  openDatabase(name: string): Promise<void>;
  execAsync(source: string): Promise<void>;
  runAsync(
    source: string,
    params: SQLiteValue[]
  ): Promise<{ lastInsertRowId: number; changes: number }>;
  getAllAsync<T>(source: string, params: SQLiteValue[]): Promise<T[]>;
  getFirstAsync<T>(source: string, params: SQLiteValue[]): Promise<T | null>;
}

class NativeSQLiteDatabase implements SQLiteDatabaseLike {
  constructor(private readonly native: NativeSQLiteModule) {}

  execAsync(source: string): Promise<void> {
    return this.native.execAsync(source);
  }

  runAsync(source: string, ...params: SQLiteValue[]) {
    return this.native.runAsync(source, params);
  }

  getAllAsync<T>(source: string, ...params: SQLiteValue[]) {
    return this.native.getAllAsync<T>(source, params);
  }

  getFirstAsync<T>(source: string, ...params: SQLiteValue[]) {
    return this.native.getFirstAsync<T>(source, params);
  }
}

let databasePromise: Promise<SQLiteDatabaseLike> | null = null;

/**
 * Open the single Android database connection shared by every storage. The
 * serialized wrapper makes a transaction one atomic unit of work so unrelated
 * async callers cannot enter its BEGIN/COMMIT window.
 */
function getDatabase(): Promise<SQLiteDatabaseLike> {
  if (!databasePromise) {
    databasePromise = (async () => {
      const native = NativeModules.KyrosSQLite as NativeSQLiteModule;
      await native.openDatabase(DATABASE_NAME);
      return createSerializedDatabase(new NativeSQLiteDatabase(native));
    })().catch((error: unknown) => {
      databasePromise = null;
      throw error;
    });
  }
  return databasePromise;
}

let storagePromise: Promise<TransactionStorage> | null = null;

/** Lazily opens the existing Android database and initializes its schema. */
export function getTransactionStorage(): Promise<TransactionStorage> {
  if (!storagePromise) {
    storagePromise = (async () => {
      const storage = createTransactionStorage(await getDatabase());
      await storage.initialize();
      return storage;
    })().catch((error: unknown) => {
      storagePromise = null;
      throw error;
    });
  }
  return storagePromise;
}

let categoryStoragePromise: Promise<CategoryStorage> | null = null;

/** Lazily opens the same database and initializes its category schema. */
export function getCategoryStorage(): Promise<CategoryStorage> {
  if (!categoryStoragePromise) {
    categoryStoragePromise = (async () => {
      // Transaction storage owns schema setup. Await it first so the two
      // storages never open competing migrations on a single connection.
      await getTransactionStorage();
      const storage = createCategoryStorage(await getDatabase());
      await storage.initialize();
      return storage;
    })().catch((error: unknown) => {
      categoryStoragePromise = null;
      throw error;
    });
  }
  return categoryStoragePromise;
}

let budgetStoragePromise: Promise<BudgetStorage> | null = null;

let recurringStoragePromise: Promise<RecurringStorage> | null = null;

let goalStoragePromise: Promise<GoalStorage> | null = null;

/** Lazily opens the same database and initializes financial goals storage. */
export function getGoalStorage(): Promise<GoalStorage> {
  if (!goalStoragePromise) {
    goalStoragePromise = (async () => {
      await getTransactionStorage();
      const storage = createGoalStorage(await getDatabase());
      await storage.initialize();
      return storage;
    })().catch((error: unknown) => {
      goalStoragePromise = null;
      throw error;
    });
  }
  return goalStoragePromise;
}

/** Lazily opens the same database and initializes recurring transactions storage. */
export function getRecurringStorage(): Promise<RecurringStorage> {
  if (!recurringStoragePromise) {
    recurringStoragePromise = (async () => {
      await getTransactionStorage();
      const storage = createRecurringStorage(await getDatabase());
      await storage.initialize();
      return storage;
    })().catch((error: unknown) => {
      recurringStoragePromise = null;
      throw error;
    });
  }
  return recurringStoragePromise;
}

/** Lazily opens the same database after the schema has reached its latest version. */
export function getBudgetStorage(): Promise<BudgetStorage> {
  if (!budgetStoragePromise) {
    budgetStoragePromise = (async () => {
      await getTransactionStorage();
      const storage = createBudgetStorage(await getDatabase());
      await storage.initialize();
      return storage;
    })().catch((error: unknown) => {
      budgetStoragePromise = null;
      throw error;
    });
  }
  return budgetStoragePromise;
}

/** Returns the initialized database instance for atomic backup and restore operations. */
export async function getDatabaseInstance(): Promise<SQLiteDatabaseLike> {
  await getTransactionStorage();
  return getDatabase();
}

let syncStoragePromise: Promise<SyncStorage> | null = null;

/**
 * Lazily opens the same initialized database for delta generation, delta
 * application, and sync readiness reporting.
 */
export function getSyncStorage(): Promise<SyncStorage> {
  if (!syncStoragePromise) {
    syncStoragePromise = (async () => {
      await getTransactionStorage();
      const storage = createSyncStorage(await getDatabase());
      await storage.initialize();
      return storage;
    })().catch((error: unknown) => {
      syncStoragePromise = null;
      throw error;
    });
  }
  return syncStoragePromise;
}

let accountStoragePromise: Promise<AccountStorage> | null = null;
export function getAccountStorage(): Promise<AccountStorage> {
  if (!accountStoragePromise) {
    accountStoragePromise = (async () => {
      await getTransactionStorage();
      const storage = createAccountStorage(await getDatabase());
      await storage.initialize();
      return storage;
    })().catch((error: unknown) => { accountStoragePromise = null; throw error; });
  }
  return accountStoragePromise;
}
