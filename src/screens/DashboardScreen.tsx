import type { BottomTabNavigationProp } from '@react-navigation/bottom-tabs';
import { type CompositeNavigationProp, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppHeader, Card, CurrencyAmount, IconCircle, Pill, ProgressBar, SectionHeader } from '../components/DesignSystem';
import { ErrorBanner, ErrorView, LoadingView } from '../components/StateViews';
import { dashboardSpending } from '../lib/dashboard';
import { formatMinorUnits } from '../lib/money';
import type { RootStackParamList, RootTabParamList } from '../navigation/types';
import { useTransactions } from '../state/TransactionsContext';
import { responsivePageContentStyle, touchTargetStyle } from '../theme/layout';
import { useTheme } from '../theme/ThemeContext';
import { designColors } from '../theme/theme';

type Navigation = CompositeNavigationProp<BottomTabNavigationProp<RootTabParamList, 'Dashboard'>, NativeStackNavigationProp<RootStackParamList>>;

// Centralized placeholders until the shared icon component lands.
function glyph(name: 'add' | 'transfer' | 'insights' | 'account' | 'investment' | 'credit' | 'reserve' | 'income' | 'expense' | 'copilot' | 'liquid') {
  return { add: '+', transfer: '⇄', insights: 'ϟ', account: '▤', investment: '↗', credit: '▱', reserve: '▣', income: '↓', expense: '↗', copilot: '✧', liquid: '◉' }[name];
}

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
  const label = { color: c.muted, fontSize: 11, fontWeight: '700' as const, letterSpacing: 0.6, textTransform: 'uppercase' as const };
  const body = { color: c.text, fontSize: 12 };
  const accountsTab = () => navigation.navigate('Accounts');
  const action = (title: string, icon: Parameters<typeof glyph>[0], onPress: () => void, primary = false) => (
    <Pressable accessibilityRole="button" accessibilityLabel={title} onPress={onPress} style={[styles.action, { flex: 1, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 5, borderRadius: 10, backgroundColor: primary ? '#2563EB' : c.inset }]}>
      <Text style={{ color: primary ? '#fff' : c.text, fontSize: 18 }}>{glyph(icon)}</Text><Text style={{ color: primary ? '#fff' : c.text, fontSize: 12, fontWeight: '700' }}>{title}</Text>
    </Pressable>
  );
  return <ScrollView style={{ flex: 1, backgroundColor: c.canvas }} contentContainerStyle={[responsivePageContentStyle, { paddingHorizontal: 16, paddingTop: insets.top, gap: 12 }]} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); void refresh().finally(() => setRefreshing(false)); }} colors={[colors.primary]} tintColor={colors.primary} />}>
    <AppHeader onProfilePress={() => navigation.navigate('Settings')} />
    {status === 'loading' ? <LoadingView /> : null}
    {status === 'error' ? <ErrorView message={error ?? 'Unknown error.'} onRetry={() => void refresh()} /> : null}
    {status === 'ready' ? <>
      {error ? <ErrorBanner message={error} /> : null}
      <Card>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 4 }}><Text style={label}>Total Net Worth</Text><Pill color={deltaColor} backgroundColor={deltaColor + '1A'}>{delta.percent === null ? '' : `${delta.percent >= 0 ? '+' : ''}${delta.percent.toFixed(1)}% `}({delta.deltaMinor >= 0 ? '+' : ''}{formatMinorUnits(delta.deltaMinor)}) 30d</Pill></View>
        <CurrencyAmount amountMinor={accountSummary.netWorth} style={{ marginTop: 6, fontSize: 32 }} />
        <Text style={[body, { color: c.muted, marginTop: 8, marginBottom: 20 }]}><Text style={{ color: colors.income, fontWeight: '700' }}>{glyph('liquid')} {formatMinorUnits(accountSummary.groupTotals.liquid)}</Text> liquid balance</Text>
        <View style={{ flexDirection: 'row', gap: 8 }}>{action('Add', 'add', () => navigation.navigate('AddTransaction'), true)}{action('Transfer', 'transfer', () => navigation.navigate('Analytics'))}{action('Insights', 'insights', () => navigation.navigate('Analytics'))}</View>
      </Card>
      <Card>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}><Text style={label}>{now.toLocaleDateString('en-US', { month: 'long' })} Spend</Text><Pill>{spend.percent === null ? 'No cap set' : `${spend.percent}% of cap`}</Pill></View>
        <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', marginVertical: 12 }}><Text style={{ color: c.text, fontSize: 24, fontWeight: '700', flexShrink: 1 }}>{formatMinorUnits(spend.spent)} <Text style={{ color: c.muted, fontSize: 12, fontWeight: '400' }}>spent</Text></Text><Text style={{ color: c.muted, fontSize: 12 }}>{cap === null ? '' : `of ${formatMinorUnits(cap)} cap`}</Text></View>
        <ProgressBar value={spend.percent === null ? 0 : spend.percent / 100} color={c.action} height={8} />
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 16, gap: 8 }}><Text style={body}>{glyph('insights')} {spend.safePerDay === null ? (cap === null ? 'Set a budget for safe spend' : 'No days left') : `${formatMinorUnits(spend.safePerDay)} / day safe spend`}</Text><Text style={{ color: c.muted, fontSize: 12 }}>{spend.daysLeft} days left</Text></View>
      </Card>
      <View><SectionHeader title="Connected Accounts" action="Manage ›" onAction={accountsTab} />
        {accounts.length === 0 ? <Card><Text style={body}>No accounts yet. Add an account to see your net worth.</Text><Pressable accessibilityRole="button" accessibilityLabel="Add an account" onPress={accountsTab} style={styles.addAccount}><Text style={{ color: c.action, fontWeight: '700' }}>Add an account →</Text></Pressable></Card> : <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>{accounts.slice(0, 4).map(account => <Card key={account.id} style={{ width: '48%', flexGrow: 1, padding: 16 }}><View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}><IconCircle size={32} color={c.action} backgroundColor={c.inset}>{glyph(account.kind === 'investment' ? 'investment' : account.kind === 'credit' ? 'credit' : account.kind === 'reserve' ? 'reserve' : 'account')}</IconCircle><Text style={label}>{account.kind}</Text></View><Text numberOfLines={1} style={{ color: c.muted, fontSize: 12 }}>{account.name}</Text><Text style={{ color: accountSummary.balances[account.id] < 0 ? colors.expense : c.text, fontSize: 16, fontWeight: '700', marginTop: 4 }}>{formatMinorUnits(accountSummary.balances[account.id] ?? 0)}</Text></Card>)}</View>}
      </View>
      <Card style={{ padding: 16 }}><SectionHeader title="Recent Activity" action="View All →" onAction={() => navigation.navigate('History')} />
        {recent.length === 0 ? <Text style={[body, { color: c.muted, marginVertical: 12 }]}>No transactions yet. Add one to see your activity.</Text> : recent.map(tx => <Pressable key={tx.id} accessibilityRole="button" accessibilityLabel={`View ${tx.description || 'transaction'} details`} onPress={() => navigation.navigate('TransactionDetail', { transactionId: tx.id })} style={styles.transaction}><IconCircle size={36} color={tx.type === 'income' ? colors.income : c.text} backgroundColor={c.inset}>{glyph(tx.type)}</IconCircle><View style={{ flex: 1 }}><Text numberOfLines={1} style={{ color: c.text, fontSize: 14, fontWeight: '700' }}>{tx.description || categories.find(category => category.id === tx.categoryId)?.name || 'Transaction'}</Text><Text numberOfLines={1} style={{ color: c.muted, fontSize: 12 }}>{categories.find(category => category.id === tx.categoryId)?.name ?? 'Other'} • {tx.date}</Text></View><Text style={{ color: tx.type === 'income' ? colors.income : c.text, fontSize: 14, fontWeight: '700' }}>{tx.type === 'income' ? '+' : '-'}{formatMinorUnits(tx.amountMinor)}</Text></Pressable>)}
      </Card>
      <Card style={{ flexDirection: 'row', gap: 12, padding: 16, backgroundColor: isDark ? c.card : '#EDF3FF', borderColor: isDark ? '#315487' : 'transparent' }}><IconCircle size={36} color={c.action} backgroundColor={isDark ? '#1B315B' : '#fff'}>{glyph('copilot')}</IconCircle><View style={{ flex: 1 }}><Text style={{ color: c.action, fontSize: 12, fontWeight: '700' }}>KYROS COPILOT <Text style={{ color: c.muted, fontWeight: '400' }}>• Trajectory</Text></Text><Text style={{ color: c.text, fontSize: 12, lineHeight: 20, marginTop: 4 }}>{spend.pacingPercent === null ? 'Add spending from last month to compare your pace.' : spend.pacingPercent === 0 ? 'Your spending matches this point last month.' : `Your spending is ${Math.abs(spend.pacingPercent)}% ${spend.pacingPercent > 0 ? 'higher' : 'lower'} than at this point last month.`}</Text></View></Card>
    </> : null}
  </ScrollView>;
}

const styles = StyleSheet.create({
  action: { ...touchTargetStyle },
  addAccount: { ...touchTargetStyle, justifyContent: 'center' },
  transaction: { ...touchTargetStyle, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 },
});
