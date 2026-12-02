import { parseAmountToMinorUnits } from './money';
import { isValidCalendarDate } from '../storage/validation';
import type { AccountKind, NewAccountInput } from '../storage/types';

export type AccountFormValues = { name: string; institution: string; kind: AccountKind; openingBalance: string; openingDate: string; creditLimit: string; dueDate: string; maskedNumber: string; subtitle: string; autoDebit: boolean };

function amount(raw: string, signed = false): number {
  const text = raw.trim();
  const negative = signed && text.startsWith('-');
  const unsigned = negative ? text.slice(1) : text;
  if (/^0+(?:\.0{1,2})?$/.test(unsigned)) return 0;
  const parsed = parseAmountToMinorUnits(unsigned);
  if (!parsed.ok) throw new Error(parsed.error);
  return negative ? -parsed.amountMinor : parsed.amountMinor;
}

export function accountFormInput(form: AccountFormValues): NewAccountInput {
  if (!form.name.trim()) throw new Error('Account name is required.');
  if (!isValidCalendarDate(form.openingDate)) throw new Error('Enter a valid opening date (YYYY-MM-DD).');
  if (form.dueDate && !isValidCalendarDate(form.dueDate)) throw new Error('Enter a valid due date (YYYY-MM-DD).');
  return { name: form.name.trim(), institution: form.institution.trim(), kind: form.kind,
    openingBalanceMinor: amount(form.openingBalance, true), openingDate: form.openingDate,
    creditLimitMinor: form.creditLimit.trim() ? amount(form.creditLimit) : null,
    dueDate: form.dueDate || null, maskedNumber: form.maskedNumber.trim() || null,
    subtitle: form.subtitle.trim() || null, autoDebit: form.autoDebit };
}
