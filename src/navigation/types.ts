import type { NavigatorScreenParams } from '@react-navigation/native';
import type { MonthScope } from '../lib/analytics';
import type { TransactionType } from '../storage/types';

/** Primary bottom navigation destinations. */
export type RootTabParamList = {
  Dashboard: undefined;
  History: undefined;
  Budgets: undefined;
  Accounts: undefined;
};

/**
 * Root stack around the tabs. Secondary screens are routes so Android system
 * Back returns to the screen that opened them. Analytics keeps the optional
 * month scope already passed by Dashboard.
 */
export type RootStackParamList = {
  MainTabs: NavigatorScreenParams<RootTabParamList> | undefined;
  AddTransaction: undefined;
  TransactionDetail: { transactionId: number };
  Analytics: { initialScope?: MonthScope } | undefined;
  Settings: undefined;
  Data: undefined;
  RecurringTransactions: undefined;
  FinancialGoals: undefined;
  CategoryManagement: { initialType?: TransactionType } | undefined;
};

/** Single source of truth for the tab bar; mirrored by the tab navigator. */
export const PRIMARY_TAB_ROUTES = [
  'Dashboard',
  'History',
  'Budgets',
  'Accounts',
] as const satisfies ReadonlyArray<keyof RootTabParamList>;

/** Single source of truth for the root stack; mirrored by the stack navigator. */
export const ROOT_STACK_ROUTES = [
  'MainTabs',
  'AddTransaction',
  'TransactionDetail',
  'Analytics',
  'Settings',
  'Data',
  'RecurringTransactions',
  'FinancialGoals',
  'CategoryManagement',
] as const satisfies ReadonlyArray<keyof RootStackParamList>;
