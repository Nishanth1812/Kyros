import type { ReactNode } from 'react';
import { Pressable, Text, View, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';
import { Icon, type IconName } from './Icon';
import { formatCurrencyParts } from '../lib/money';
import { useTheme } from '../theme/ThemeContext';
import { designColors, tokens } from '../theme/theme';

function useDesignColors() {
  const { isDark } = useTheme();
  return designColors[isDark ? 'dark' : 'light'];
}

export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const c = useDesignColors();
  return <View style={[{ backgroundColor: c.card, borderColor: c.border, borderWidth: 1, borderRadius: tokens.radii.card, padding: 20 }, style]}>{children}</View>;
}

export function Pill({ children, color, backgroundColor }: { children: ReactNode; color?: string; backgroundColor?: string }) {
  const c = useDesignColors();
  return <View style={{ alignSelf: 'flex-start', borderRadius: 999, paddingHorizontal: 10, paddingVertical: 3, backgroundColor: backgroundColor ?? c.inset }}><Text style={{ ...tokens.type.labelSmall, color: color ?? c.text }}>{children}</Text></View>;
}
export const Badge = Pill;

export function IconCircle({ name, color, backgroundColor, size = 40 }: { name: IconName; color?: string; backgroundColor?: string; size?: number }) {
  const c = useDesignColors();
  return <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: backgroundColor ?? c.inset, alignItems: 'center', justifyContent: 'center' }}><Icon name={name} color={color ?? c.action} size={size / 2} /></View>;
}

export function SectionHeader({ title, action, onAction }: { title: string; action?: string; onAction?: () => void }) {
  const c = useDesignColors();
  return <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}><Text accessibilityRole="header" style={{ color: c.muted, ...tokens.type.labelSmall, fontFamily: 'Inter-700', letterSpacing: 0.8, textTransform: 'uppercase' }}>{title}</Text>{action && onAction ? <Pressable onPress={onAction} accessibilityRole="button" style={{ minHeight: 48, minWidth: 48, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: c.action, ...tokens.type.label }}>{action}</Text></Pressable> : null}</View>;
}

export function ProgressBar({ value, color, segments, height = 6, gradient = false }: { value: number; color?: string; segments?: { value: number; color: string }[]; height?: number; gradient?: boolean }) {
  const c = useDesignColors();
  const clamp = (n: number) => Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : 0;
  let remaining = 1;
  const parts = (segments ?? [{ value, color: color ?? c.action }]).map(part => { const width = Math.min(remaining, clamp(part.value)); remaining -= width; return { ...part, width }; });
  return <View accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: Math.round((1 - remaining) * 100) }} style={{ height, borderRadius: height / 2, backgroundColor: c.inset, overflow: 'hidden', flexDirection: 'row' }}>{parts.map((part, index) => <View key={index} style={{ width: `${part.width * 100}%`, backgroundColor: part.color, flexDirection: 'row' }}>{gradient ? [0.18, 0.12, 0.06, 0].map((opacity, step) => <View key={step} style={{ flex: 1, backgroundColor: `rgba(255,255,255,${opacity})` }} />) : null}</View>)}</View>;
}

export function CurrencyAmount({ amountMinor, style, fractionStyle }: { amountMinor: number; style?: StyleProp<TextStyle>; fractionStyle?: StyleProp<TextStyle> }) {
  const c = useDesignColors();
  const { whole, fraction } = formatCurrencyParts(amountMinor);
  return <Text style={[{ color: c.text, ...tokens.type.metric }, style]}>{whole}<Text style={[{ fontSize: 18, color: c.muted }, fractionStyle]}>{fraction}</Text></Text>;
}

export function AppHeader({ onProfilePress, onNotificationsPress, status }: { onProfilePress?: () => void; onNotificationsPress?: () => void; status?: string }) {
  const c = useDesignColors();
  return <View style={{ height: 64, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: c.canvas }}><View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}><Text accessibilityRole="header" style={{ ...tokens.type.headline, fontFamily: 'SpaceGrotesk-700', letterSpacing: -0.5, color: c.text }}>KYROS</Text>{status ? <Pill color={c.growth} backgroundColor={c.growth + '1A'}>{status.toUpperCase()}</Pill> : null}</View><View style={{ flexDirection: 'row', alignItems: 'center' }}>{onNotificationsPress ? <Pressable accessibilityRole="button" accessibilityLabel="Notifications" onPress={onNotificationsPress} style={{ width: 48, height: 48, alignItems: 'center', justifyContent: 'center' }}><Icon name="notifications" color={c.text} size={22} /></Pressable> : null}{onProfilePress ? <Pressable accessibilityRole="button" accessibilityLabel="Open settings" onPress={onProfilePress} style={{ width: 48, height: 48, alignItems: 'center', justifyContent: 'center' }}><IconCircle name="person" size={32} color="#FFFFFF" backgroundColor="#2563EB" /></Pressable> : null}</View></View>;
}
