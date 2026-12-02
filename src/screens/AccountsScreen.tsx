import { useRef, useState } from 'react';
import { Alert, Modal, Pressable, ScrollView, Switch, Text, TextInput, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { AppHeader, Card, CurrencyAmount, ProgressBar } from '../components/DesignSystem';
import { Icon, type IconName } from '../components/Icon';
import { accountFormInput, type AccountFormValues } from '../lib/accountForm';
import { todayISO } from '../lib/dates';
import { amountMinorToInput, formatMinorUnits } from '../lib/money';
import type { RootStackParamList } from '../navigation/types';
import { useTransactions } from '../state/TransactionsContext';
import type { Account, AccountKind } from '../storage/types';
import { useTheme } from '../theme/ThemeContext';
import { designColors } from '../theme/theme';

const kinds: AccountKind[] = ['liquid', 'investment', 'credit', 'cash', 'reserve'];
const icons: Record<'liquid' | 'investment' | 'credit', IconName> = { liquid: 'account_balance', investment: 'trending_up', credit: 'credit_card' };

function initialForm(account?: Account): AccountFormValues {
  return { name: account?.name ?? '', institution: account?.institution ?? '', kind: account?.kind ?? 'liquid',
    openingBalance: account ? amountMinorToInput(account.openingBalanceMinor) : '0', openingDate: account?.openingDate ?? todayISO(),
    creditLimit: account?.creditLimitMinor != null ? amountMinorToInput(account.creditLimitMinor) : '', dueDate: account?.dueDate ?? '',
    maskedNumber: account?.maskedNumber ?? '', subtitle: account?.subtitle ?? '', autoDebit: account?.autoDebit ?? false };
}

function AccountForm({ account, onClose }: { account?: Account; onClose: () => void }) {
  const { colors, isDark } = useTheme();
  const { addAccount, updateAccount, deleteAccount } = useTransactions();
  const [form, setForm] = useState(() => initialForm(account));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const set = (key: keyof AccountFormValues, value: string | boolean) => setForm(old => ({ ...old, [key]: value }));
  const save = async () => {
    if (busyRef.current) return;
    try {
      const input = accountFormInput(form);
      busyRef.current = true; setBusy(true); setError('');
      if (account) await updateAccount(account.id, input); else await addAccount(input);
      onClose();
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not save account.'); }
    finally { busyRef.current = false; setBusy(false); }
  };
  const remove = () => Alert.alert('Delete account?', 'Transactions remain, but will no longer be linked to this account.', [
    { text: 'Cancel', style: 'cancel' }, { text: 'Delete', style: 'destructive', onPress: () => {
      if (busyRef.current || !account) return;
      busyRef.current = true; setBusy(true);
      void deleteAccount(account.id).then(onClose).catch(e => setError(e instanceof Error ? e.message : 'Could not delete account.')).finally(() => { busyRef.current = false; setBusy(false); });
    } },
  ]);
  const field = (label: string, key: keyof AccountFormValues, keyboard: 'default' | 'decimal-pad' = 'default') => <View key={key} style={{ gap: 6 }}><Text style={[{ fontFamily: isDark ? 'HankenGrotesk-400' : 'Inter-400' }, { color: colors.textPrimary, fontFamily: isDark ? 'HankenGrotesk-600' : 'Inter-600' }]}>{label}</Text><TextInput accessibilityLabel={label} value={form[key] as string} onChangeText={value => set(key, value)} editable={!busy} keyboardType={keyboard} placeholderTextColor={colors.textSecondary} style={[{ fontFamily: isDark ? 'HankenGrotesk-400' : 'Inter-400' }, { minHeight: 50, borderWidth: 1, borderColor: colors.border, borderRadius: 12, paddingHorizontal: 12, color: colors.textPrimary, backgroundColor: colors.surface }]} /></View>;
  const button = (label: string, action: () => void, primary = false) => <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={busy} onPress={action} style={{ minHeight: 48, paddingHorizontal: 16, alignItems: 'center', justifyContent: 'center', borderRadius: 10, backgroundColor: primary ? colors.primary : colors.surfaceElevated }}><Text style={[{ fontFamily: isDark ? 'HankenGrotesk-400' : 'Inter-400' }, { color: primary ? colors.onPrimary : colors.textPrimary, fontFamily: isDark ? 'HankenGrotesk-700' : 'Inter-700' }]}>{label}</Text></Pressable>;
  return <Modal visible animationType="slide" onRequestClose={() => { if (!busy) onClose(); }}><ScrollView keyboardShouldPersistTaps="handled" style={{ backgroundColor: colors.background }} contentContainerStyle={{ padding: 20, gap: 16, paddingBottom: 40 }}>
    <Text accessibilityRole="header" style={[{ fontFamily: isDark ? 'HankenGrotesk-400' : 'Inter-400' }, { fontSize: 24, fontFamily: isDark ? 'HankenGrotesk-700' : 'Inter-700', color: colors.textPrimary }]}>{account ? 'Edit account' : 'Add account'}</Text>
    {field('Account name', 'name')}{field('Institution', 'institution')}
    <Text style={[{ fontFamily: isDark ? 'HankenGrotesk-400' : 'Inter-400' }, { color: colors.textPrimary, fontFamily: isDark ? 'HankenGrotesk-600' : 'Inter-600' }]}>Account kind</Text><View accessibilityRole="radiogroup" accessibilityLabel="Account kind" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{kinds.map(kind => <Pressable key={kind} accessibilityRole="radio" accessibilityState={{ selected: form.kind === kind }} accessibilityLabel={kind} disabled={busy} onPress={() => set('kind', kind)} style={{ minHeight: 48, justifyContent: 'center', paddingHorizontal: 14, borderRadius: 24, borderWidth: 1, borderColor: form.kind === kind ? colors.primary : colors.border, backgroundColor: form.kind === kind ? colors.subtleGreen : colors.surface }}><Text style={[{ fontFamily: isDark ? 'HankenGrotesk-400' : 'Inter-400' }, { color: colors.textPrimary, textTransform: 'capitalize' }]}>{kind}</Text></Pressable>)}</View>
    {field('Opening balance in rupees (use - for debt)', 'openingBalance')}{field('Opening date (YYYY-MM-DD)', 'openingDate')}{field('Credit limit in rupees (optional)', 'creditLimit', 'decimal-pad')}{field('Due date (YYYY-MM-DD, optional)', 'dueDate')}{field('Masked number (optional)', 'maskedNumber')}{field('Subtitle (optional)', 'subtitle')}
    <View style={{ minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}><Text style={[{ fontFamily: isDark ? 'HankenGrotesk-400' : 'Inter-400' }, { color: colors.textPrimary }]}>Auto-debit</Text><Switch accessibilityLabel="Auto-debit" value={form.autoDebit} disabled={busy} onValueChange={value => set('autoDebit', value)} /></View>
    {error ? <Text accessibilityRole="alert" style={[{ fontFamily: isDark ? 'HankenGrotesk-400' : 'Inter-400' }, { color: colors.danger }]}>{error}</Text> : null}
    {button(account ? 'Save account' : 'Add account', () => void save(), true)}{button('Cancel', onClose)}{account ? button('Delete account', remove) : null}
  </ScrollView></Modal>;
}

export default function AccountsScreen() {
  const { isDark, colors } = useTheme();
  const insets = useSafeAreaInsets();
  const c = designColors[isDark ? 'dark' : 'light'];
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { accounts, accountSummary: summary } = useTransactions();
  const [editing, setEditing] = useState<Account | null | undefined>(undefined);
  const groups = [
    { key: 'liquid' as const, title: 'Liquid & Operating', accounts: accounts.filter(a => ['liquid', 'cash', 'reserve'].includes(a.kind)), total: summary.groupTotals.liquid, color: c.action },
    { key: 'investment' as const, title: 'Investments & Capital', accounts: accounts.filter(a => a.kind === 'investment'), total: summary.groupTotals.investment, color: c.growth },
    { key: 'credit' as const, title: 'Credit & Liabilities', accounts: accounts.filter(a => a.kind === 'credit'), total: summary.groupTotals.credit, color: c.loss },
  ];
  const total = summary.grossAssets + Math.abs(summary.totalLiabilities);
  const delta = summary.netWorthDelta30d;
  return <View style={{ flex: 1, backgroundColor: c.canvas }}><ScrollView contentContainerStyle={{ paddingHorizontal: 16, paddingTop: insets.top, paddingBottom: 32, gap: 20 }}>
    <AppHeader onProfilePress={() => navigation.navigate('Settings')} />
    <Card style={{ gap: 16, padding: 20, overflow: 'hidden' }}><View pointerEvents="none" style={{ position: 'absolute', right: -30, top: -70, width: 180, height: 180, borderRadius: 90, backgroundColor: c.action, opacity: isDark ? 0.08 : 0.035 }} /><Text style={[{ fontFamily: isDark ? 'HankenGrotesk-400' : 'Inter-400' }, { color: c.muted, fontSize: 11, fontFamily: isDark ? 'HankenGrotesk-700' : 'Inter-700', letterSpacing: 0.7 }]}>TOTAL NET WORTH</Text>
      <CurrencyAmount amountMinor={summary.netWorth} style={{ fontSize: 32 }} />
      <Text style={[{ fontFamily: isDark ? 'HankenGrotesk-400' : 'Inter-400' }, { color: delta.deltaMinor < 0 ? colors.expense : colors.income, fontFamily: isDark ? 'HankenGrotesk-600' : 'Inter-600' }]}>{delta.percent === null ? '30-day change' : `${delta.percent >= 0 ? '+' : ''}${delta.percent.toFixed(1)}% over 30 days`} ({delta.deltaMinor > 0 ? '+' : ''}{formatMinorUnits(delta.deltaMinor)})</Text>
      <ProgressBar value={1} height={8} segments={[{ value: total ? summary.grossAssets / total : 0, color: c.action }, { value: total ? Math.abs(summary.totalLiabilities) / total : 0, color: c.loss }]} />
      <View style={{ flexDirection: 'row', backgroundColor: c.inset, padding: 12, borderRadius: 10 }}><View style={{ flex: 1 }}><Text style={[{ fontFamily: isDark ? 'HankenGrotesk-400' : 'Inter-400' }, { color: c.muted }]}>Gross Assets</Text><Text style={[{ fontFamily: isDark ? 'HankenGrotesk-400' : 'Inter-400' }, { color: c.text, fontFamily: isDark ? 'HankenGrotesk-700' : 'Inter-700' }]}>{formatMinorUnits(summary.grossAssets)}</Text></View><View style={{ flex: 1 }}><Text style={[{ fontFamily: isDark ? 'HankenGrotesk-400' : 'Inter-400' }, { color: c.muted }]}>Total Liabilities</Text><Text style={[{ fontFamily: isDark ? 'HankenGrotesk-400' : 'Inter-400' }, { color: colors.expense, fontFamily: isDark ? 'HankenGrotesk-700' : 'Inter-700' }]}>{formatMinorUnits(summary.totalLiabilities)}</Text></View></View>
      <Pressable accessibilityRole="button" accessibilityLabel="Add an account manually" onPress={() => setEditing(null)} style={{ minHeight: 48, borderRadius: 10, backgroundColor: c.action, alignItems: 'center', justifyContent: 'center' }}><Text style={[{ fontFamily: isDark ? 'HankenGrotesk-400' : 'Inter-400' }, { color: '#fff', fontFamily: isDark ? 'HankenGrotesk-700' : 'Inter-700', fontSize: 15 }]}>Add account</Text></Pressable>
    </Card>
    {accounts.length === 0 ? <Card><Text style={[{ fontFamily: isDark ? 'HankenGrotesk-400' : 'Inter-400' }, { color: c.text, fontFamily: isDark ? 'HankenGrotesk-700' : 'Inter-700', fontSize: 18 }]}>No accounts yet</Text><Text style={[{ fontFamily: isDark ? 'HankenGrotesk-400' : 'Inter-400' }, { color: c.muted, marginTop: 8 }]}>Add an account to track your balances and net worth.</Text></Card> : null}
    {groups.filter(group => group.accounts.length > 0).map(group => <View key={group.key} style={{ gap: 10 }}><View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}><Text accessibilityRole="header" style={[{ fontFamily: isDark ? 'HankenGrotesk-400' : 'Inter-400' }, { color: c.text, fontFamily: isDark ? 'HankenGrotesk-700' : 'Inter-700', fontSize: 17, flexShrink: 1 }]}><Icon name={icons[group.key]} color={group.color} size={18} />{group.title}</Text><Text style={[{ fontFamily: isDark ? 'HankenGrotesk-400' : 'Inter-400' }, { color: group.key === 'liquid' ? c.text : group.color, fontFamily: isDark ? 'HankenGrotesk-700' : 'Inter-700' }]}>{formatMinorUnits(group.total)}</Text></View>
      {group.accounts.map(account => { const balance = summary.balances[account.id] ?? 0; const utilisation = account.creditLimitMinor ? Math.max(0, -balance) / account.creditLimitMinor : null; return <Pressable key={account.id} accessibilityRole="button" accessibilityLabel={`Edit ${account.name}, balance ${formatMinorUnits(balance)}`} onPress={() => setEditing(account)}><Card style={{ padding: 14, gap: 12 }}><View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}><View style={{ width: 40, height: 40, borderRadius: 9, backgroundColor: /^#[0-9a-f]{6}$/i.test(account.institutionColor ?? '') ? account.institutionColor! : c.action, justifyContent: 'center', alignItems: 'center' }}><Text style={[{ fontFamily: isDark ? 'HankenGrotesk-400' : 'Inter-400' }, { color: '#fff', fontSize: 11, fontFamily: isDark ? 'HankenGrotesk-700' : 'Inter-700' }]}>{(account.institutionInitials || account.institution.slice(0, 3) || account.name.slice(0, 2)).toUpperCase()}</Text></View><View style={{ flex: 1 }}><Text numberOfLines={1} style={[{ fontFamily: isDark ? 'HankenGrotesk-400' : 'Inter-400' }, { color: c.text, fontFamily: isDark ? 'HankenGrotesk-700' : 'Inter-700', fontSize: 14 }]}>{account.name}</Text><Text numberOfLines={2} style={[{ fontFamily: isDark ? 'HankenGrotesk-400' : 'Inter-400' }, { color: c.muted, fontSize: 12, marginTop: 3 }]}>{[account.subtitle || account.institution, account.maskedNumber ? `•••• ${account.maskedNumber}` : null].filter(Boolean).join(' · ')}</Text></View><View style={{ alignItems: 'flex-end' }}><Text style={[{ fontFamily: isDark ? 'HankenGrotesk-400' : 'Inter-400' }, { color: balance < 0 ? colors.expense : c.text, fontFamily: isDark ? 'HankenGrotesk-700' : 'Inter-700', fontSize: 14 }]}>{formatMinorUnits(balance)}</Text>{utilisation !== null ? <Text style={[{ fontFamily: isDark ? 'HankenGrotesk-400' : 'Inter-400' }, { color: c.muted, fontSize: 11 }]}>{(utilisation * 100).toFixed(1)}% utilized</Text> : null}</View></View>
      {account.kind === 'credit' && utilisation !== null ? <ProgressBar value={utilisation} color={c.loss} /> : null}{account.kind === 'credit' && (account.dueDate || account.autoDebit) ? <View style={{ backgroundColor: c.inset, padding: 10, borderRadius: 8 }}><Text style={[{ fontFamily: isDark ? 'HankenGrotesk-400' : 'Inter-400' }, { color: c.muted, fontSize: 12 }]}>{[account.dueDate ? `Due ${account.dueDate}` : null, account.autoDebit ? 'Auto-debit' : null].filter(Boolean).join(' · ')}</Text></View> : null}</Card></Pressable>; })}</View>)}
    <Card style={{ gap: 8 }}><Text style={[{ fontFamily: isDark ? 'HankenGrotesk-400' : 'Inter-400' }, { color: c.text, fontSize: 16, fontFamily: isDark ? 'HankenGrotesk-700' : 'Inter-700' }]}><Icon name="verified_user" color={c.growth} size={18} />Your data, on your device</Text><Text style={[{ fontFamily: isDark ? 'HankenGrotesk-400' : 'Inter-400' }, { color: c.muted, lineHeight: 20 }]}>Kyros stores account data locally. Accounts are entered manually; bank linking is not available.</Text></Card>
  </ScrollView>{editing !== undefined ? <AccountForm key={editing?.id ?? 'new'} account={editing ?? undefined} onClose={() => setEditing(undefined)} /> : null}</View>;
}
