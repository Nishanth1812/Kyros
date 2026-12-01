import type { SQLiteDatabaseLike } from './types';

/**
 * Wraps a single shared SQLite connection in a FIFO gate so that a transaction
 * holds the connection for its entire BEGIN/COMMIT window.
 *
 * The native Android executor already serialises individual statements, but a
 * transaction body contains `await` gaps. Without this gate, unrelated calls
 * from other storages slip into the gap, join the transaction, and are either
 * committed with it or lost on rollback. All statements go through `db`; the
 * gate makes a transaction one atomic queue item and hands its task a direct
 * handle (`tx`) whose statements bypass the queue because the gate is held.
 */
export function createSerializedDatabase(raw: SQLiteDatabaseLike): SQLiteDatabaseLike {
  let tail: Promise<unknown> = Promise.resolve();
  let unusable = false;

  function enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const result = tail.then(() => {
      if (unusable) throw new Error('SQLite connection is unavailable after a failed rollback.');
      return operation();
    });
    // A rejected operation must not break the queue for later callers.
    tail = result.then(
      () => undefined,
      () => undefined
    );
    return result;
  }

  // The handle passed to a transaction task. Its statements run immediately:
  // the gate is already held by the transaction that created it.
  const direct: SQLiteDatabaseLike = {
    execAsync: (source) => raw.execAsync(source),
    runAsync: (source, ...params) => raw.runAsync(source, ...params),
    getAllAsync: (source, ...params) => raw.getAllAsync(source, ...params),
    getFirstAsync: (source, ...params) => raw.getFirstAsync(source, ...params),
    // Re-entering a transaction inside its own task must not emit a second
    // BEGIN; it is already part of the enclosing transaction.
    withTransactionAsync: (task) => task(direct),
  };

  return {
    execAsync: (source) => enqueue(() => raw.execAsync(source)),
    runAsync: (source, ...params) => enqueue(() => raw.runAsync(source, ...params)),
    getAllAsync: (source, ...params) => enqueue(() => raw.getAllAsync(source, ...params)),
    getFirstAsync: (source, ...params) => enqueue(() => raw.getFirstAsync(source, ...params)),
    withTransactionAsync: (task) =>
      enqueue(async () => {
        await raw.execAsync('BEGIN;');
        try {
          await task(direct);
          await raw.execAsync('COMMIT;');
        } catch (error) {
          try {
            await raw.execAsync('ROLLBACK;');
          } catch {
            // The connection may still contain uncommitted writes.
            unusable = true;
          }
          throw error;
        }
      }),
  };
}

/**
 * Run `task` inside one SQLite transaction. All callers (schema, backup,
 * sync, and the entity storages) share this helper so every transaction uses
 * the same isolation gate. The task receives a transaction-scoped handle and
 * must use it for statements; using the outer `db` inside the task would queue
 * behind the very transaction that is waiting for it.
 */
export async function withAtomicTransaction<T>(
  db: SQLiteDatabaseLike,
  task: (tx: SQLiteDatabaseLike) => Promise<T>
): Promise<T> {
  if (typeof db.withTransactionAsync === 'function') {
    let result!: T;
    await db.withTransactionAsync(async (tx) => {
      result = await task(tx);
    });
    return result;
  }

  // Fallback for connections without a transaction API (e.g. test adapters).
  await db.execAsync('BEGIN;');
  try {
    const result = await task(db);
    await db.execAsync('COMMIT;');
    return result;
  } catch (error) {
    try {
      await db.execAsync('ROLLBACK;');
    } catch {
      // ignore rollback errors
    }
    throw error;
  }
}
