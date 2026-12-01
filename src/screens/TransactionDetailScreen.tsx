import { useState } from 'react';
import { Alert, Pressable, ScrollView, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon } from '../components/Icon';
import { Card, Pill } from '../components/DesignSystem';
import EditTransactionModal from '../components/EditTransactionModal';
import { formatDisplayDate } from '../lib/dates';
import { formatMinorUnits } from '../lib/money';
import { parseTags } from '../lib/transactionSearch';
import type { RootStackParamList } from '../navigation/types';
import { useTransactions } from '../state/TransactionsContext';
import { useTheme } from '../theme/ThemeContext';
import { designColors } from '../theme/theme';

export default function TransactionDetailScreen({ route, navigation }: NativeStackScreenProps<RootStackParamList, 'TransactionDetail'>) {
  const { transactions, categories, accounts, status, deleteTransaction, updateTransaction, addCategory } = useTransactions();
  const { isDark, colors } = useTheme();
  const c = designColors[isDark ? 'dark' : 'light'];
  const insets = useSafeAreaInsets();
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const transaction = transactions.find(t => t.id === route.params.transactionId);
  const category = categories.find(item => item.id === transaction?.categoryId);
  const account = accounts.find(item => item.id === transaction?.accountId);
  const button = (label: string, action: () => void, backgroundColor: string, color: string) => <Pressable onPress={action} accessibilityRole="button" accessibilityLabel={label} style={{ minHeight: 52, borderRadius: 12, backgroundColor, alignItems: 'center', justifyContent: 'center', marginTop: 12 }}><Text style={[{ fontFamily: 'Inter-400' }, { color, fontFamily: 'Inter-700', fontSize: 15 }]}>{label}</Text></Pressable>;
  const remove = () => {
    if (!transaction) return;
    Alert.alert('Delete transaction', 'Delete this transaction? This cannot be undone.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => { void deleteTransaction(transaction.id).then(() => navigation.goBack()).catch(cause => setError(cause instanceof Error ? cause.message : 'Could not delete transaction.')); } },
    ]);
  };
  return <View style={{ flex: 1, backgroundColor: c.canvas, paddingTop: insets.top }}>
    <View style={{ minHeight: 64, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', backgroundColor: c.card }}>
      <Pressable onPress={() => navigation.goBack()} accessibilityRole="button" accessibilityLabel="Go back" style={{ width: 48, height: 48, justifyContent: 'center' }}><Icon name="arrow_back" color={c.text} size={32} /></Pressable>
      <Text accessibilityRole="header" style={[{ fontFamily: 'Inter-400' }, { color: c.text, fontSize: 18, fontFamily: 'Inter-700' }]}>Transaction Detail</Text>
    </View>
    {!transaction ? <View style={{ padding: 24 }}><Text style={[{ fontFamily: 'Inter-400' }, { color: c.text }]}>{status === 'loading' ? 'Loading transaction…' : 'This transaction is no longer available.'}</Text></View> : <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 40, gap: 16 }}>
      <Card style={{ alignItems: 'center', paddingVertical: 24 }}>
        <View style={{ width: 64, height: 64, borderRadius: 16, backgroundColor: c.inset, alignItems: 'center', justifyContent: 'center' }}><Icon name="receipt_long" color={c.action} size={30} /></View>
        <Text style={[{ fontFamily: 'Inter-400' }, { color: c.text, fontFamily: 'Inter-700', fontSize: 21, textAlign: 'center', marginTop: 16 }]}>{transaction.description || category?.name || 'Transaction'}</Text>
        <Text style={[{ fontFamily: 'Inter-400' }, { color: c.muted, marginTop: 5 }]}>{category?.name ?? 'Uncategorized'}</Text>
        <Text style={[{ fontFamily: 'Inter-400' }, { color: transaction.type === 'income' ? colors.income : c.text, fontSize: 32, fontFamily: 'SpaceGrotesk-700', lineHeight: 40, letterSpacing: -0.96, marginTop: 16 }]}>{transaction.type === 'income' ? '+' : '−'}{formatMinorUnits(transaction.amountMinor)}</Text>
        <Text style={[{ fontFamily: 'Inter-400' }, { color: c.muted, marginTop: 16 }]}>{formatDisplayDate(transaction.date)}</Text>
      </Card>
      <Card>
        <Text style={[{ fontFamily: 'Inter-400' }, { color: c.muted, fontSize: 11, fontFamily: 'Inter-700', letterSpacing: 0.6 }]}>PAYMENT DETAILS</Text>
        <View style={{ backgroundColor: c.inset, borderRadius: 12, padding: 14, marginTop: 16, flexDirection: 'row', alignItems: 'center', gap: 12 }}><Icon name="credit_card" color={c.action} /><View><Text style={[{ fontFamily: 'Inter-400' }, { color: c.text, fontFamily: 'Inter-700' }]}>{account?.name ?? 'Unlinked account'}</Text>{account?.maskedNumber ? <Text style={[{ fontFamily: 'Inter-400' }, { color: c.muted }]}>{account.maskedNumber}</Text> : null}</View></View>
        <Text style={[{ fontFamily: 'Inter-400' }, { color: c.muted, marginTop: 20, marginBottom: 10 }]}>Assigned Categories & Tags</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}><Pill backgroundColor={c.action} color="#FFFFFF">{category?.name ?? 'Uncategorized'}</Pill>{parseTags(transaction.description).map(tag => <Pill key={tag}>{tag}</Pill>)}</View>
      </Card>
      <Card><Text style={[{ fontFamily: 'Inter-400' }, { color: c.muted, fontSize: 11, fontFamily: 'Inter-700', letterSpacing: 0.6 }]}>TRANSACTION MEMO</Text><Text style={[{ fontFamily: 'Inter-400' }, { color: c.text, backgroundColor: c.inset, borderRadius: 8, padding: 12, marginTop: 12 }]}>{transaction.notes || 'No memo'}</Text></Card>
      {error ? <Text accessibilityRole="alert" style={[{ fontFamily: 'Inter-400' }, { color: colors.danger }]}>{error}</Text> : null}
      <View>{button('Edit transaction', () => setEditing(true), c.action, '#FFFFFF')}{button('Delete transaction', remove, c.card, colors.danger)}</View>
    </ScrollView>}
    <EditTransactionModal transaction={editing ? transaction ?? null : null} categories={categories.filter(item => !item.isArchived || item.id === transaction?.categoryId)} onClose={() => setEditing(false)} onCreateCategory={addCategory} onSubmit={async input => { if (transaction) await updateTransaction(transaction.id, input); }} />
  </View>;
}
