import { createInitGuard } from './initGuard';
import { initializeSchema } from './schema';
import { withAtomicTransaction } from './transaction';
import { createSyncStorage } from './syncStorage';
import { isValidCalendarDate, MAX_AMOUNT_MINOR_UNITS } from './validation';
import type { Account, AccountStorage, NewAccountInput, SQLiteDatabaseLike, SQLiteValue } from './types';

export const ACCOUNT_COLUMNS = 'id, name, institution, kind, opening_balance_minor, opening_date, credit_limit_minor, due_date, auto_debit, masked_number, subtitle, institution_initials, institution_color, sort_order, last_synced_at, created_at, updated_at';
export interface AccountRow {
  id: number; name: string; institution: string; kind: Account['kind'];
  opening_balance_minor: number; opening_date: string; credit_limit_minor: number | null;
  due_date: string | null; auto_debit: number | null; masked_number: string | null;
  subtitle: string | null; institution_initials: string | null; institution_color: string | null;
  sort_order: number; last_synced_at: number | null; created_at: number; updated_at: number;
}
export function rowToAccount(r: AccountRow): Account {
  return { id: r.id, name: r.name, institution: r.institution, kind: r.kind,
    openingBalanceMinor: r.opening_balance_minor, openingDate: r.opening_date,
    creditLimitMinor: r.credit_limit_minor, dueDate: r.due_date,
    autoDebit: r.auto_debit == null ? null : r.auto_debit === 1,
    maskedNumber: r.masked_number, subtitle: r.subtitle, institutionInitials: r.institution_initials,
    institutionColor: r.institution_color, sortOrder: r.sort_order, lastSyncedAt: r.last_synced_at,
    createdAt: r.created_at, updatedAt: r.updated_at };
}
export function accountValues(a: Account): SQLiteValue[] {
  return [a.id, a.name, a.institution, a.kind, a.openingBalanceMinor, a.openingDate,
    a.creditLimitMinor, a.dueDate, a.autoDebit == null ? null : a.autoDebit ? 1 : 0,
    a.maskedNumber, a.subtitle, a.institutionInitials, a.institutionColor,
    a.sortOrder, a.lastSyncedAt, a.createdAt, a.updatedAt];
}
export function normalizeAccount(input: NewAccountInput): Omit<Account, 'id' | 'createdAt' | 'updatedAt'> {
  if (!input || typeof input.name !== 'string' || !input.name.trim()) throw new Error('Account name is required.');
  if (typeof input.institution !== 'string') throw new Error('Account institution must be a string.');
  if (!['liquid', 'investment', 'credit', 'cash', 'reserve'].includes(input.kind)) throw new Error('Invalid account kind.');
  if (!Number.isSafeInteger(input.openingBalanceMinor) || Math.abs(input.openingBalanceMinor) > MAX_AMOUNT_MINOR_UNITS) throw new Error('Invalid opening balance.');
  if (typeof input.openingDate !== 'string' || !isValidCalendarDate(input.openingDate)) throw new Error('Invalid opening date.');
  if (input.creditLimitMinor != null && (!Number.isSafeInteger(input.creditLimitMinor) || input.creditLimitMinor < 0 || input.creditLimitMinor > MAX_AMOUNT_MINOR_UNITS)) throw new Error('Invalid credit limit.');
  if (input.dueDate != null && (typeof input.dueDate !== 'string' || !isValidCalendarDate(input.dueDate))) throw new Error('Invalid due date.');
  if (input.autoDebit != null && typeof input.autoDebit !== 'boolean') throw new Error('Invalid auto debit.');
  for (const field of ['maskedNumber', 'subtitle', 'institutionInitials', 'institutionColor'] as const) {
    if (input[field] != null && typeof input[field] !== 'string') throw new Error(`Invalid ${field}.`);
  }
  if (input.sortOrder != null && !Number.isSafeInteger(input.sortOrder)) throw new Error('Invalid sort order.');
  if (input.lastSyncedAt != null && (!Number.isSafeInteger(input.lastSyncedAt) || input.lastSyncedAt < 0)) throw new Error('Invalid sync timestamp.');
  return { name: input.name.trim(), institution: input.institution.trim(), kind: input.kind,
    openingBalanceMinor: input.openingBalanceMinor, openingDate: input.openingDate,
    creditLimitMinor: input.creditLimitMinor ?? null, dueDate: input.dueDate ?? null,
    autoDebit: input.autoDebit ?? null, maskedNumber: input.maskedNumber ?? null,
    subtitle: input.subtitle ?? null, institutionInitials: input.institutionInitials ?? null,
    institutionColor: input.institutionColor ?? null, sortOrder: input.sortOrder ?? 0,
    lastSyncedAt: input.lastSyncedAt ?? null };
}
export async function writeAccount(db: SQLiteDatabaseLike, account: Account): Promise<void> {
  await db.runAsync(`INSERT OR REPLACE INTO accounts (${ACCOUNT_COLUMNS}) VALUES (${Array(17).fill('?').join(', ')});`, ...accountValues(account));
}
export function createAccountStorage(db: SQLiteDatabaseLike): AccountStorage {
  const init = createInitGuard(() => initializeSchema(db));
  async function get(id: number, tx: SQLiteDatabaseLike) {
    const row = await tx.getFirstAsync<AccountRow>(`SELECT ${ACCOUNT_COLUMNS} FROM accounts WHERE id = ?`, id);
    return row ? rowToAccount(row) : null;
  }
  return {
    initialize: init,
    async listAccounts() { await init(); return (await db.getAllAsync<AccountRow>(`SELECT ${ACCOUNT_COLUMNS} FROM accounts ORDER BY sort_order, id`)).map(rowToAccount); },
    async addAccount(input) {
      await init(); const fields = normalizeAccount(input); const now = Date.now();
      return withAtomicTransaction(db, async tx => {
        const row = await tx.getFirstAsync<{ max_id: number }>(`SELECT MAX(
          COALESCE((SELECT MAX(id) FROM accounts), 0),
          COALESCE((SELECT MAX(entity_id) FROM deleted_tombstones WHERE entity_type = 'account'), 0),
          COALESCE((SELECT MAX(account_id) FROM transactions), 0),
          COALESCE((SELECT seq FROM sqlite_sequence WHERE name = 'accounts'), 0)) AS max_id`);
        const id = (row?.max_id ?? 0) + 1;
        if (!Number.isSafeInteger(id)) throw new Error('Account ID limit reached.');
        const account = { id, ...fields, createdAt: now, updatedAt: now };
        await writeAccount(tx, account);
        return account;
      });
    },
    async updateAccount(id, input) {
      await init(); return withAtomicTransaction(db, async tx => {
        const existing = await get(id, tx); if (!existing) throw new Error(`Account ${id} does not exist.`);
        const account = { id, ...normalizeAccount({ ...existing, ...input }), createdAt: existing.createdAt, updatedAt: Math.max(Date.now(), existing.updatedAt + 1) };
        await writeAccount(tx, account); return account;
      });
    },
    async deleteAccount(id) {
      await init(); if (!Number.isSafeInteger(id) || id <= 0) return;
      await withAtomicTransaction(db, async tx => {
        const existing = await get(id, tx); if (!existing) return;
        await tx.runAsync('DELETE FROM accounts WHERE id = ?', id);
        await createSyncStorage(tx, { initialized: true }).recordTombstone('account', id, Math.max(Date.now(), existing.updatedAt + 1));
      });
    },
  };
}
