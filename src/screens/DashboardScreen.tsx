import type { BottomTabNavigationProp } from '@react-navigation/bottom-tabs';
import { type CompositeNavigationProp, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppHeader, Card, CurrencyAmount, IconCircle, Pill, ProgressBar, SectionHeader } from '../components/DesignSystem';
import { Icon, type IconName } from '../components/Icon';
import { ErrorBanner, ErrorView, LoadingView } from '../components/StateViews';
import { dashboardSpending } from '../lib/dashboard';
import { formatMinorUnits } from '../lib/money';
import type { RootStackParamList, RootTabParamList } from '../navigation/types';
import { useTransactions } from '../state/TransactionsContext';
import { responsivePageContentStyle, touchTargetStyle } from '../theme/layout';
import { useTheme } from '../theme/ThemeContext';
import { designColors } from '../theme/theme';

type Navigation = CompositeNavigationProp<BottomTabNavigationProp<RootTabParamList, 'Dashboard'>, NativeStackNavigationProp<RootStackParamList>>;

export default function DashboardScreen() {
  const navigation = useNavigation<Navigation>();
  const insets = useSafeAreaInsets();
  const { colors, isDark } = useTheme();
  const c = designColors[isDark ? 'dark' : 'light'];
  const { transactions, categories, accounts, accountSummary, budgets, status, error, refresh } = useTransactions();
  const [refreshing, setRefreshing] = useState(false);
  const now = new Date();
  const cap = budgets.find(b => b.categoryId === null)?.amountMinor ?? null;
  let spend: ReturnType<typeof dashboardSpending>;
  try {
    spend = dashboardSpending(transactions, now, cap);
  } catch (cause) {
    return <ErrorView message={cause instanceof Error ? cause.message : 'Unable to calculate spending.'} onRetry={() => void refresh()} />;
  }
  const recent = [...transactions].sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt || b.id - a.id).slice(0, 4);
  const delta = accountSummary.netWorthDelta30d;
  const deltaColor = delta.deltaMinor < 0 ? colors.expense : colors.income;
  const label = { color: c.muted, fontSize: 11, fontFamily: isDark ? 'HankenGrotesk-700' : 'Inter-700', letterSpacing: 0.6, textTransform: 'uppercase' as const };
  const body = { color: c.text, fontSize: 12 };
  const accountsTab = () => navigation.navigate('Accounts');
  const action = (title: string, icon: IconName, onPress: () => void, primary = false) => (
    <Pressable accessibilityRole="button" accessibilityLabel={title} onPress={onPress} style={[styles.action, { flex: 1, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 5, borderRadius: 10, backgroundColor: primary ? '#2563EB' : c.inset }]}>
      <Icon name={icon} color={primary ? '#fff' : c.text} size={18} /><Text style={[{ fontFamily: isDark ? 'HankenGrotesk-400' : 'Inter-400' }, { color: primary ? '#fff' : c.text, fontSize: 12, fontFamily: isDark ? 'HankenGrotesk-700' : 'Inter-700' }]}>{title}</Text>
    </Pressable>
  );
  return <ScrollView style={{ flex: 1, backgroundColor: c.canvas }} contentContainerStyle={[responsivePageContentStyle, { paddingHorizontal: 16, paddingTop: insets.top, gap: 12 }]} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); void refresh().finally(() => setRefreshing(false)); }} colors={[colors.primary]} tintColor={colors.primary} />}>
    <AppHeader onProfilePress={() => navigation.navigate('Settings')} />
    {status === 'loading' ? <LoadingView /> : null}
    {status === 'error' ? <ErrorView message={error ?? 'Unknown error.'} onRetry={() => void refresh()} /> : null}
    {status === 'ready' ? <>
      {error ? <ErrorBanner message={error} /> : null}
      <Card style={{ overflow: 'hidden' }}>
        <View pointerEvents="none" style={{ position: 'absolute', right: -30, top: -70, width: 180, height: 180, borderRadius: 90, backgroundColor: c.action, opacity: isDark ? 0.08 : 0.035 }} />
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 4 }}><Text style={[{ fontFamily: isDark ? 'HankenGrotesk-400' : 'Inter-400' }, label]}>Total Net Worth</Text><Pill color={deltaColor} backgroundColor={deltaColor + '1A'}>{delta.percent === null ? '' : `${delta.percent >= 0 ? '+' : ''}${delta.percent.toFixed(1)}% `}({delta.deltaMinor >= 0 ? '+' : ''}{formatMinorUnits(delta.deltaMinor)}) 30d</Pill></View>
        <CurrencyAmount amountMinor={accountSummary.netWorth} style={{ marginTop: 6, fontSize: 32 }} />
        <Text style={[{ fontFamily: isDark ? 'HankenGrotesk-400' : 'Inter-400' }, [body, { color: c.muted, marginTop: 8, marginBottom: 20 }]]}><Text style={[{ fontFamily: isDark ? 'HankenGrotesk-400' : 'Inter-400' }, { color: colors.income, fontFamily: isDark ? 'HankenGrotesk-700' : 'Inter-700' }]}><Icon name="check_circle" color={colors.income} size={14} /> {formatMinorUnits(accountSummary.groupTotals.liquid)}</Text> liquid balance</Text>
        <View style={{ flexDirection: 'row', gap: 8 }}>{action('Add', 'add', () => navigation.navigate('AddTransaction'), true)}{action('Transfer', 'swap_horiz', () => navigation.navigate('Analytics'))}{action('Insights', 'bolt', () => navigation.navigate('Analytics'))}</View>
      </Card>
      <Card>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}><Text style={[{ fontFamily: isDark ? 'HankenGrotesk-400' : 'Inter-400' }, label]}>{now.toLocaleDateString('en-US', { month: 'long' })} Spend</Text><Pill>{spend.percent === null ? 'No cap set' : `${spend.percent}% of cap`}</Pill></View>
        <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', marginVertical: 12 }}><Text style={[{ fontFamily: isDark ? 'HankenGrotesk-400' : 'Inter-400' }, { color: c.text, fontSize: 24, fontFamily: 'SpaceGrotesk-700', lineHeight: 32, letterSpacing: -0.48, flexShrink: 1 }]}>{formatMinorUnits(spend.spent)} <Text style={[{ fontFamily: isDark ? 'HankenGrotesk-400' : 'Inter-400' }, { color: c.muted, fontSize: 12, fontFamily: isDark ? 'HankenGrotesk-400' : 'Inter-400' }]}>spent</Text></Text><Text style={[{ fontFamily: isDark ? 'HankenGrotesk-400' : 'Inter-400' }, { color: c.muted, fontSize: 12 }]}>{cap === null ? '' : `of ${formatMinorUnits(cap)} cap`}</Text></View>
        <ProgressBar value={spend.percent === null ? 0 : spend.percent / 100} color={c.action} height={8} gradient />
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 16, gap: 8 }}><Text style={[{ fontFamily: isDark ? 'HankenGrotesk-400' : 'Inter-400' }, body]}><Icon name="bolt" color={c.action} size={14} /> {spend.safePerDay === null ? (cap === null ? 'Set a budget for safe spend' : 'No days left') : `${formatMinorUnits(spend.safePerDay)} / day safe spend`}</Text><Text style={[{ fontFamily: isDark ? 'HankenGrotesk-400' : 'Inter-400' }, { color: c.muted, fontSize: 12 }]}>{spend.daysLeft} days left</Text></View>
      </Card>
      <View><SectionHeader title="Connected Accounts" action="Manage" onAction={accountsTab} />
        {accounts.length === 0 ? <Card><Text style={[{ fontFamily: isDark ? 'HankenGrotesk-400' : 'Inter-400' }, body]}>No accounts yet. Add an account to see your net worth.</Text><Pressable accessibilityRole="button" accessibilityLabel="Add an account" onPress={accountsTab} style={styles.addAccount}><Text style={[{ fontFamily: isDark ? 'HankenGrotesk-400' : 'Inter-400' }, { color: c.action, fontFamily: isDark ? 'HankenGrotesk-700' : 'Inter-700' }]}>Add an account</Text></Pressable></Card> : <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>{accounts.slice(0, 4).map(account => <Card key={account.id} style={{ width: '48%', flexGrow: 1, padding: 16 }}><View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}><IconCircle size={32} color={c.action} backgroundColor={c.inset} name={account.kind === 'investment' ? 'show_chart' : account.kind === 'credit' ? 'credit_card' : account.kind === 'reserve' ? 'lock' : 'account_balance'} /><Text style={[{ fontFamily: isDark ? 'HankenGrotesk-400' : 'Inter-400' }, label]}>{account.kind}</Text></View><Text numberOfLines={1} style={[{ fontFamily: isDark ? 'HankenGrotesk-400' : 'Inter-400' }, { color: c.muted, fontSize: 12 }]}>{account.name}</Text><Text style={[{ fontFamily: isDark ? 'HankenGrotesk-400' : 'Inter-400' }, { color: accountSummary.balances[account.id] < 0 ? colors.expense : c.text, fontSize: 16, fontFamily: isDark ? 'HankenGrotesk-700' : 'Inter-700', marginTop: 4 }]}>{formatMinorUnits(accountSummary.balances[account.id] ?? 0)}</Text></Card>)}</View>}
      </View>
      <Card style={{ padding: 16 }}><SectionHeader title="Recent Activity" action="View All" onAction={() => navigation.navigate('History')} />
        {recent.length === 0 ? <Text style={[{ fontFamily: isDark ? 'HankenGrotesk-400' : 'Inter-400' }, [body, { color: c.muted, marginVertical: 12 }]]}>No transactions yet. Add one to see your activity.</Text> : recent.map(tx => <Pressable key={tx.id} accessibilityRole="button" accessibilityLabel={`View ${tx.description || 'transaction'} details`} onPress={() => navigation.navigate('TransactionDetail', { transactionId: tx.id })} style={styles.transaction}><IconCircle size={36} color={tx.type === 'income' ? colors.income : c.text} backgroundColor={c.inset} name={tx.type === 'income' ? 'arrow_downward' : 'receipt_long'} /><View style={{ flex: 1 }}><Text numberOfLines={1} style={[{ fontFamily: isDark ? 'HankenGrotesk-400' : 'Inter-400' }, { color: c.text, fontSize: 14, fontFamily: isDark ? 'HankenGrotesk-700' : 'Inter-700' }]}>{tx.description || categories.find(category => category.id === tx.categoryId)?.name || 'Transaction'}</Text><Text numberOfLines={1} style={[{ fontFamily: isDark ? 'HankenGrotesk-400' : 'Inter-400' }, { color: c.muted, fontSize: 12 }]}>{categories.find(category => category.id === tx.categoryId)?.name ?? 'Other'} • {tx.date}</Text></View><Text style={[{ fontFamily: isDark ? 'HankenGrotesk-400' : 'Inter-400' }, { color: tx.type === 'income' ? colors.income : c.text, fontSize: 14, fontFamily: isDark ? 'HankenGrotesk-700' : 'Inter-700' }]}>{tx.type === 'income' ? '+' : '-'}{formatMinorUnits(tx.amountMinor)}</Text></Pressable>)}
      </Card>
      <Card style={{ flexDirection: 'row', gap: 12, padding: 16, backgroundColor: isDark ? c.card : '#EDF3FF', borderColor: isDark ? '#315487' : 'transparent' }}><IconCircle name="auto_awesome" size={36} color={c.action} backgroundColor={isDark ? '#1B315B' : '#fff'} /><View style={{ flex: 1 }}><Text style={[{ fontFamily: isDark ? 'HankenGrotesk-400' : 'Inter-400' }, { color: c.action, fontSize: 12, fontFamily: isDark ? 'HankenGrotesk-700' : 'Inter-700' }]}>KYROS COPILOT <Text style={[{ fontFamily: isDark ? 'HankenGrotesk-400' : 'Inter-400' }, { color: c.muted, fontFamily: isDark ? 'HankenGrotesk-400' : 'Inter-400' }]}>• Trajectory</Text></Text><Text style={[{ fontFamily: isDark ? 'HankenGrotesk-400' : 'Inter-400' }, { color: c.text, fontSize: 12, lineHeight: 20, marginTop: 4 }]}>{spend.pacingPercent === null ? 'Add spending from last month to compare your pace.' : spend.pacingPercent === 0 ? 'Your spending matches this point last month.' : `Your spending is ${Math.abs(spend.pacingPercent)}% ${spend.pacingPercent > 0 ? 'higher' : 'lower'} than at this point last month.`}</Text></View></Card>
    </> : null}
  </ScrollView>;
}

const styles = StyleSheet.create({
  action: { ...touchTargetStyle },
  addAccount: { ...touchTargetStyle, justifyContent: 'center' },
  transaction: { ...touchTargetStyle, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 },
});
