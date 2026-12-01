import { expect, test } from 'bun:test';
import { createAccountStorage, createTransactionStorage, createSyncStorage } from '../src/storage';
import { accountBalance } from '../src/lib/accounts';
import { createBunSqliteAdapter } from './helpers/bunSqliteAdapter';

test('accounts derive balances and deletion retains linked transactions with a tombstone', async () => {
  const { db, close } = createBunSqliteAdapter();
  try {
    const accounts = createAccountStorage(db);
    await accounts.initialize();
    const account = await accounts.addAccount({ name: 'Checking', institution: 'Bank', kind: 'liquid', openingBalanceMinor: 1000, openingDate: '2026-01-01' });
    const category = await db.getFirstAsync<{id: number}>("SELECT id FROM categories WHERE type = 'expense' LIMIT 1");
    const transactions = createTransactionStorage(db);
    const transaction = await transactions.addTransaction({ type: 'expense', amountMinor: 250, date: '2026-01-02', categoryId: category!.id, accountId: account.id });
    expect(accountBalance(account, [transaction])).toBe(750);
    await accounts.deleteAccount(account.id);
    expect(await accounts.listAccounts()).toEqual([]);
    expect((await transactions.getTransactionById(transaction.id))?.accountId).toBe(account.id);
    expect((await createSyncStorage(db).listTombstones()).some(t => t.entityType === 'account' && t.entityId === account.id)).toBe(true);
  } finally { close(); }
});

test('account links survive sync and backup, and legacy payloads remain valid', async () => {
  const { generateSyncDelta, applySyncDelta, exportBackupData, restoreBackupData, validateBackupPayload } = await import('../src/storage');
  const first = createBunSqliteAdapter(); const second = createBunSqliteAdapter(); const third = createBunSqliteAdapter();
  try {
    const accounts = createAccountStorage(first.db); await accounts.initialize();
    const account = await accounts.addAccount({ name: 'Card', institution: 'Bank', kind: 'credit', openingBalanceMinor: -500, openingDate: '2026-01-01', creditLimitMinor: 2000 });
    const cat = await first.db.getFirstAsync<{id: number}>("SELECT id FROM categories WHERE type = 'expense' LIMIT 1");
    await createTransactionStorage(first.db).addTransaction({ type: 'expense', amountMinor: 100, date: '2026-01-10', categoryId: cat!.id, accountId: account.id });
    await applySyncDelta(second.db, await generateSyncDelta(first.db, 0));
    expect((await createAccountStorage(second.db).listAccounts())[0]).toEqual(account);
    expect((await createTransactionStorage(second.db).listTransactions())[0].accountId).toBe(account.id);
    const backup = await exportBackupData(first.db);
    await createAccountStorage(third.db).initialize();
    await restoreBackupData(third.db, backup);
    expect((await createAccountStorage(third.db).listAccounts())[0]).toEqual(account);
    expect((await createTransactionStorage(third.db).listTransactions())[0].accountId).toBe(account.id);
    delete backup.data.accounts;
    for (const transaction of backup.data.transactions) delete transaction.accountId;
    expect(validateBackupPayload(backup).data.accounts).toEqual([]);
  } finally { first.close(); second.close(); third.close(); }
});

test('selectors use opening dates, signed flows, groups, and a 30-day inclusive window', async () => {
  const { netWorth, grossAssets, totalLiabilities, groupTotals, creditUtilisationPct, netWorthDelta30d } = await import('../src/lib/accounts');
  const { db, close } = createBunSqliteAdapter();
  try {
    const storage = createAccountStorage(db); await storage.initialize();
    const checking = await storage.addAccount({ name: 'Checking', institution: '', kind: 'liquid', openingBalanceMinor: 1000, openingDate: '2026-01-01' });
    const credit = await storage.addAccount({ name: 'Credit', institution: '', kind: 'credit', openingBalanceMinor: -400, openingDate: '2026-01-01', creditLimitMinor: 1000 });
    const investment = await storage.addAccount({ name: 'Investments', institution: '', kind: 'investment', openingBalanceMinor: 2000, openingDate: '2026-01-01' });
    const base = { id: 1, categoryId: 1, createdAt: 1, description: null };
    const txs = [
      { ...base, type: 'income' as const, amountMinor: 100, date: '2025-12-31', accountId: checking.id },
      { ...base, type: 'income' as const, amountMinor: 300, date: '2026-01-02', accountId: checking.id },
      { ...base, type: 'expense' as const, amountMinor: 100, date: '2026-01-31', accountId: credit.id },
      { ...base, type: 'income' as const, amountMinor: 999, date: '2026-01-31', accountId: 999 },
    ];
    const accounts = [checking, credit, investment];
    expect(accountBalance(checking, txs)).toBe(1300);
    expect(netWorth(accounts, txs)).toBe(2800);
    expect(grossAssets(accounts, txs)).toBe(3300);
    expect(totalLiabilities(accounts, txs)).toBe(-500);
    expect(groupTotals(accounts, txs)).toEqual({ liquid: 1300, investment: 2000, credit: -500 });
    expect(creditUtilisationPct(accounts, txs)).toBe(50);
    expect(netWorthDelta30d(accounts, txs, '2026-01-31')).toEqual({ deltaMinor: 200, percent: 200 / 2600 * 100 });
    expect(creditUtilisationPct([checking], txs)).toBeNull();
    expect(() => accountBalance({ ...checking, openingBalanceMinor: Number.MAX_SAFE_INTEGER }, txs)).toThrow();
  } finally { close(); }
});

test('account writes validate input and preserve links on transaction edits', async () => {
  const { db, close } = createBunSqliteAdapter();
  try {
    const accounts = createAccountStorage(db); await accounts.initialize();
    const valid = { name: 'Account', institution: 'Bank', kind: 'cash' as const, openingBalanceMinor: 0, openingDate: '2026-01-01' };
    for (const bad of [{ name: ' ' }, { kind: 'invalid' }, { openingBalanceMinor: 1.5 }, { openingBalanceMinor: Number.MAX_SAFE_INTEGER + 1 }, { openingDate: '2026-02-30' }, { creditLimitMinor: -1 }, { autoDebit: 'yes' }]) {
      await expect(accounts.addAccount({ ...valid, ...bad } as any)).rejects.toThrow();
    }
    const account = await accounts.addAccount(valid);
    expect((await accounts.updateAccount(account.id, { name: ' Renamed ' })).name).toBe('Renamed');
    const cat = await db.getFirstAsync<{id: number}>("SELECT id FROM categories WHERE type = 'expense' LIMIT 1");
    const txs = createTransactionStorage(db);
    const input = { type: 'expense', amountMinor: 10, date: '2026-01-01', categoryId: cat!.id, accountId: account.id };
    const tx = await txs.addTransaction(input);
    const { accountId, ...legacy } = input;
    expect((await txs.updateTransaction(tx.id, legacy)).accountId).toBe(account.id);
    await expect(txs.addTransaction({ ...input, accountId: 999 })).rejects.toThrow();
    expect((await txs.updateTransaction(tx.id, { ...legacy, accountId: null })).accountId).toBeNull();
  } finally { close(); }
});

test('v4 migration preserves transactions and tombstones while adding accounts', async () => {
  const { initializeSchema } = await import('../src/storage');
  const { db, close } = createBunSqliteAdapter();
  try {
    await initializeSchema(db);
    await db.execAsync(`DROP TABLE accounts; ALTER TABLE transactions DROP COLUMN account_id; ALTER TABLE transactions DROP COLUMN notes;
      ALTER TABLE deleted_tombstones RENAME TO old_tombstones;
      CREATE TABLE deleted_tombstones (id INTEGER PRIMARY KEY AUTOINCREMENT, entity_type TEXT NOT NULL CHECK (entity_type IN ('transaction','category','budget','recurring','goal')), entity_id INTEGER NOT NULL, deleted_at INTEGER NOT NULL);
      DROP TABLE old_tombstones; PRAGMA user_version = 4;`);
    const cat = await db.getFirstAsync<{id: number}>("SELECT id FROM categories WHERE type = 'expense' LIMIT 1");
    await db.runAsync("INSERT INTO transactions (id,type,amount_minor,date,created_at,category_id,updated_at) VALUES (42,'expense',20,'2026-01-01',1,?,1)", cat!.id);
    await db.execAsync("INSERT INTO deleted_tombstones (entity_type,entity_id,deleted_at) VALUES ('goal', 8, 2)");
    await initializeSchema(db);
    const tx = await createTransactionStorage(db).getTransactionById(42);
    expect(tx?.accountId).toBeNull(); expect(tx?.amountMinor).toBe(20);
    expect((await createSyncStorage(db).listTombstones()).some(t => t.entityType === 'goal' && t.entityId === 8)).toBe(true);
    expect((await createAccountStorage(db).listAccounts())).toEqual([]);
  } finally { close(); }
});

test('account tombstones replicate and old sync deltas retain existing transaction links', async () => {
  const { generateSyncDelta, applySyncDelta } = await import('../src/storage');
  const first = createBunSqliteAdapter(); const second = createBunSqliteAdapter();
  try {
    const accounts = createAccountStorage(first.db); await accounts.initialize();
    const account = await accounts.addAccount({ name: 'A', institution: '', kind: 'reserve', openingBalanceMinor: 50, openingDate: '2026-01-01' });
    const cat = await first.db.getFirstAsync<{id: number}>("SELECT id FROM categories WHERE type = 'expense' LIMIT 1");
    const tx = await createTransactionStorage(first.db).addTransaction({ type: 'expense', amountMinor: 5, date: '2026-01-01', categoryId: cat!.id, accountId: account.id });
    await applySyncDelta(second.db, await generateSyncDelta(first.db, 0));
    const delta = await generateSyncDelta(first.db, 0);
    delete delta.changes.accounts;
    delete delta.changes.transactions[0].accountId;
    delta.changes.transactions[0].updatedAt = (tx.updatedAt ?? 0) + 100;
    await applySyncDelta(second.db, delta);
    expect((await createTransactionStorage(second.db).getTransactionById(tx.id))?.accountId).toBe(account.id);
    await accounts.deleteAccount(account.id);
    await applySyncDelta(second.db, await generateSyncDelta(first.db, 0));
    expect(await createAccountStorage(second.db).listAccounts()).toEqual([]);
    expect((await createTransactionStorage(second.db).getTransactionById(tx.id))?.accountId).toBe(account.id);
  } finally { first.close(); second.close(); }
});

test('a restored account tombstone cannot be reused by a new account', async () => {
  const { exportBackupData, restoreBackupData } = await import('../src/storage');
  const first = createBunSqliteAdapter(); const second = createBunSqliteAdapter();
  try {
    const source = createAccountStorage(first.db); await source.initialize();
    const input = { name: 'A', institution: '', kind: 'cash' as const, openingBalanceMinor: 0, openingDate: '2026-01-01' };
    const deleted = await source.addAccount(input); await source.deleteAccount(deleted.id);
    await createAccountStorage(second.db).initialize(); await restoreBackupData(second.db, await exportBackupData(first.db));
    expect((await createAccountStorage(second.db).addAccount(input)).id).not.toBe(deleted.id);
  } finally { first.close(); second.close(); }
});

test('transaction memo survives edits, sync and backup', async () => {
  const { generateSyncDelta, applySyncDelta, exportBackupData, restoreBackupData } = await import('../src/storage');
  const first = createBunSqliteAdapter(); const second = createBunSqliteAdapter(); const third = createBunSqliteAdapter();
  try {
    const txs = createTransactionStorage(first.db); await txs.initialize();
    const cat = await first.db.getFirstAsync<{id: number}>("SELECT id FROM categories WHERE type = 'expense' LIMIT 1");
    const input = { type: 'expense', amountMinor: 5, date: '2026-01-01', categoryId: cat!.id };
    const tx = await txs.addTransaction({ ...input, notes: 'Lunch with team' });
    expect((await txs.updateTransaction(tx.id, input)).notes).toBe('Lunch with team');
    await applySyncDelta(second.db, await generateSyncDelta(first.db, 0));
    expect((await createTransactionStorage(second.db).getTransactionById(tx.id))?.notes).toBe('Lunch with team');
    await createTransactionStorage(third.db).initialize(); await restoreBackupData(third.db, await exportBackupData(first.db));
    expect((await createTransactionStorage(third.db).getTransactionById(tx.id))?.notes).toBe('Lunch with team');
  } finally { first.close(); second.close(); third.close(); }
});

test('new account IDs do not relink orphaned transaction references', async () => {
  const { db, close } = createBunSqliteAdapter();
  try {
    const accounts = createAccountStorage(db); await accounts.initialize();
    const cat = await db.getFirstAsync<{id: number}>("SELECT id FROM categories WHERE type = 'expense' LIMIT 1");
    await db.runAsync("INSERT INTO transactions (type,amount_minor,date,created_at,category_id,updated_at,account_id) VALUES ('expense',5,'2026-01-01',1,?,1,7)", cat!.id);
    const created = await accounts.addAccount({ name: 'New', institution: '', kind: 'cash', openingBalanceMinor: 0, openingDate: '2026-01-01' });
    expect(created.id).toBeGreaterThan(7);
  } finally { close(); }
});
