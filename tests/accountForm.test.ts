import { expect, test } from 'bun:test';
import { accountFormInput } from '../src/lib/accountForm';

const form = { name: 'Card', institution: 'Bank', kind: 'credit' as const, openingBalance: '-123.45', openingDate: '2026-01-01', creditLimit: '500', dueDate: '2026-02-28', maskedNumber: '1234', subtitle: '', autoDebit: true };
test('converts signed opening balance and optional credit details', () => {
  expect(accountFormInput(form)).toMatchObject({ openingBalanceMinor: -12345, creditLimitMinor: 50000, dueDate: '2026-02-28', maskedNumber: '1234' });
});
test('accepts zero opening balance and rejects invalid dates', () => {
  expect(accountFormInput({ ...form, openingBalance: '0', creditLimit: '', dueDate: '' }).openingBalanceMinor).toBe(0);
  expect(() => accountFormInput({ ...form, dueDate: '2026-02-30' })).toThrow();
});
