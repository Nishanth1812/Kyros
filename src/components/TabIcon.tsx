import type { PRIMARY_TAB_ROUTES } from '../navigation/types';
import { Icon, type IconName } from './Icon';

const icons: Record<(typeof PRIMARY_TAB_ROUTES)[number], IconName> = {
  Dashboard: 'dashboard',
  History: 'receipt_long',
  Budgets: 'pie_chart',
  Accounts: 'account_balance_wallet',
};

export function TabIcon({ name, color, size = 24 }: { name: (typeof PRIMARY_TAB_ROUTES)[number]; color: string; size?: number }) {
  return <Icon name={icons[name]} color={color} size={size} />;
}
