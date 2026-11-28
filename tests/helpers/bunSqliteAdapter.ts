import { Database } from 'bun:sqlite';
import type { SQLiteDatabaseLike } from '../../src/storage/types';

export interface BunSqliteAdapterOptions {
  /**
   * When set, throw this error after a transactional task has run but before
   * COMMIT, so rollback behavior can be verified in tests.
   */
  failBeforeCommit?: Error;
}

/**
 * Adapts bun:sqlite's synchronous Database to the async SQLiteDatabaseLike
 * interface used by the storage layer.
 * Intended for Node/Bun test verification only.
 */
export function createBunSqliteAdapter(
  filename: string = ':memory:',
  options: BunSqliteAdapterOptions = {}
): {
  db: SQLiteDatabaseLike;
  raw: Database;
  close: () => void;
} {
  const raw = new Database(filename, { create: true });

  // Production wraps the connection in createSerializedDatabase, so a
  // transaction owns the connection for its whole BEGIN/COMMIT window. Mirror
  // that here: overlapping withTransactionAsync calls queue instead of opening
  // nested transactions (which bun:sqlite rejects with "transaction within a
  // transaction").
  let tail: Promise<void> = Promise.resolve();

  const db: SQLiteDatabaseLike = {
    async execAsync(source: string): Promise<void> {
      raw.exec(source);
    },

    async runAsync(source: string, ...params: any[]) {
      const stmt = raw.query(source);
      const result = stmt.run(...params) as any;
      const lastInsertRowId = Number(
        result?.lastInsertRowId ?? result?.lastInsertRowid ?? 0
      );
      const changes = Number(result?.changes ?? 0);
      return { lastInsertRowId, changes };
    },

    async getAllAsync<T = any>(source: string, ...params: any[]): Promise<T[]> {
      const stmt = raw.query(source);
      return stmt.all(...params) as T[];
    },

    async getFirstAsync<T = any>(source: string, ...params: any[]): Promise<T | null> {
      const stmt = raw.query(source);
      const row = stmt.get(...params) as T | null | undefined;
      return row ?? null;
    },

    withTransactionAsync(task: (tx: SQLiteDatabaseLike) => Promise<void>): Promise<void> {
      // bun:sqlite transactions are synchronous; execute task steps sequentially.
      // The test adapter doubles as its own transaction handle, and the gate
      // keeps a second caller from starting a transaction inside this one.
      const run = async () => {
        raw.exec('BEGIN;');
        try {
          await task(db);
          if (options.failBeforeCommit) {
            throw options.failBeforeCommit;
          }
          raw.exec('COMMIT;');
        } catch (err) {
          try {
            raw.exec('ROLLBACK;');
          } catch {
            // ignore
          }
          throw err;
        }
      };
      const result = tail.then(run);
      tail = result.then(
        () => undefined,
        () => undefined
      );
      return result;
    },
  };

  return {
    db,
    raw,
    close: () => raw.close(),
  };
}
