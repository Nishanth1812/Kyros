import { View } from 'react-native';
import type { PRIMARY_TAB_ROUTES } from '../navigation/types';

export function TabIcon({ name, color }: { name: (typeof PRIMARY_TAB_ROUTES)[number]; color: string }) {
  if (name === 'Dashboard') return <View style={{ width: 22, height: 22, flexDirection: 'row', flexWrap: 'wrap', gap: 2 }}>{[0, 1, 2, 3].map(i => <View key={i} style={{ width: 9, height: 9, borderWidth: 1.8, borderColor: color, borderRadius: 2 }} />)}</View>;
  if (name === 'History') return <View style={{ width: 18, height: 22, borderWidth: 1.8, borderColor: color, borderRadius: 2, padding: 3, justifyContent: 'space-around' }}>{[0, 1, 2].map(i => <View key={i} style={{ height: 1.5, backgroundColor: color }} />)}</View>;
  if (name === 'Budgets') return <View style={{ width: 22, height: 22, borderWidth: 1.8, borderColor: color, borderRadius: 11, overflow: 'hidden' }}><View style={{ position: 'absolute', left: 9, top: 0, width: 10, height: 10, borderLeftWidth: 1.8, borderBottomWidth: 1.8, borderColor: color }} /></View>;
  return <View style={{ width: 22, height: 17, borderWidth: 1.8, borderColor: color, borderRadius: 3, justifyContent: 'center', alignItems: 'flex-end' }}><View style={{ width: 8, height: 6, borderWidth: 1.5, borderColor: color, borderRadius: 2 }} /></View>;
}
