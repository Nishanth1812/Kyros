import { describe, expect, test } from 'bun:test';
import { formatCurrencyParts } from '../src/lib/money';

describe('formatCurrencyParts', () => {
  test('splits exact Indian-grouped paise for separate decimal styling', () => {
    expect(formatCurrencyParts(184285040)).toEqual({ whole: '₹18,42,850', fraction: '.40' });
    expect(formatCurrencyParts(-1)).toEqual({ whole: '-₹0', fraction: '.01' });
    expect(formatCurrencyParts(Number.MAX_SAFE_INTEGER)).toEqual({ whole: '₹9,00,71,99,25,47,409', fraction: '.91' });
  });
});
