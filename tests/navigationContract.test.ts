import { describe, expect, it } from 'bun:test';

import {
  PRIMARY_TAB_ROUTES,
  ROOT_STACK_ROUTES,
} from '../src/navigation/types';

describe('Task 4 navigation contract', () => {
  it('keeps the four primary bottom tab destinations', () => {
    expect([...PRIMARY_TAB_ROUTES]).toEqual([
      'Dashboard',
      'History',
      'Budgets',
      'Accounts',
    ]);
  });

  it('registers every secondary destination on the root stack', () => {
    expect([...ROOT_STACK_ROUTES]).toEqual([
      'MainTabs',
      'AddTransaction',
      'TransactionDetail',
      'Analytics',
      'Settings',
      'Data',
      'RecurringTransactions',
      'FinancialGoals',
      'CategoryManagement',
    ]);
  });

  it('keeps Settings off the tab bar and reachable as a stack route', () => {
    expect(PRIMARY_TAB_ROUTES).not.toContain('Settings');
    expect(ROOT_STACK_ROUTES).toContain('Settings');
  });

  it('keeps Data off the tab bar and reachable as a stack route', () => {
    expect(PRIMARY_TAB_ROUTES).not.toContain('Data');
    expect(ROOT_STACK_ROUTES).toContain('Data');
  });
});

