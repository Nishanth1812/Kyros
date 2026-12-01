/**
 * Central visual language for Kyros.
 *
 * `lightColors` is the shipped palette; `darkColors` is its dark counterpart
 * consumed through `src/theme/ThemeContext.tsx`. The legacy tokens (`text`,
 * `textMuted`, `danger`, …) are kept so screens that have not migrated to the
 * themed-styles rollout keep compiling and rendering with the light palette.
 */

export type ThemeMode = 'system' | 'light' | 'dark';

export interface ThemeColors {
  /* Design-spec tokens (Pillar 4, 2026-11-24 expansion design). */
  background: string;
  surface: string;
  surfaceElevated: string;
  textPrimary: string;
  textSecondary: string;
  border: string;
  primary: string;
  expense: string;
  income: string;
  warning: string;
  /* Legacy tokens retained for the screens pending the themed-styles rollout. */
  text: string;
  textMuted: string;
  danger: string;
  onPrimary: string;
  subtleGreen: string;
  subtleRed: string;
  subtleWarning: string;
  errorBackground: string;
  accent: string;
  primaryDark: string;
}

/**
 * Light palette.
 *
 * Deviations from the design-spec table, all forced by the contrast contract
 * (AAA, >= 7:1, for `textPrimary`/`textSecondary` on `background` and
 * `surface`; AA, >= 4.5:1, for `income`/`expense` because they are rendered as
 * amount text):
 * - `textSecondary` `#64748B` (slate-500) reaches only 4.76:1 on white, so it
 *   is darkened one step to slate-600 `#475569` (7.58:1 on surface, 7.24:1 on
 *   background).
 * - `income` `#16A34A` reaches only 3.30:1 on white, so it uses `#15803D`
 *   (green-700, 5.02:1). `expense` `#DC2626` already clears AA at 4.83:1.
 * - `danger` is the error foreground: `#B91C1C` keeps error text readable on
 *   `errorBackground`/`subtleRed` (5.67:1) where the lighter spec red failed.
 */
export const lightColors: ThemeColors = {
  background: '#F8F9FA',
  surface: '#FFFFFF',
  surfaceElevated: '#FFFFFF',
  textPrimary: '#0F172A',
  textSecondary: '#475569',
  border: '#E2E8F0',
  primary: '#2563EB',
  expense: '#DC2626',
  income: '#15803D',
  warning: '#D97706',

  text: '#0F172A',
  textMuted: '#475569',
  danger: '#B91C1C',
  onPrimary: '#FFFFFF',
  subtleGreen: '#E7F2EB',
  subtleRed: '#FBEDEA',
  subtleWarning: '#FEF3C7',
  errorBackground: '#FBEDEA',
  accent: '#D97706',
  primaryDark: '#1D4ED8',
};

/**
 * Dark palette.
 *
 * The OLED canvas is pure black, with charcoal for cards and raised surfaces.
 * Text and semantic foreground colors remain high-contrast on each surface.
 */
export const darkColors: ThemeColors = {
  background: '#000000',
  surface: '#13151F',
  surfaceElevated: '#1E2230',
  textPrimary: '#F8FAFC',
  textSecondary: '#C0CAD5',
  border: '#66717F',
  primary: '#4EDEA3',
  expense: '#F87171',
  income: '#4ADE80',
  warning: '#FBBF24',

  text: '#F8FAFC',
  textMuted: '#C0CAD5',
  danger: '#FCA5A5',
  onPrimary: '#0B1220',
  subtleGreen: '#10251A',
  subtleRed: '#2B1418',
  subtleWarning: '#2A210F',
  errorBackground: '#301417',
  accent: '#FBBF24',
  primaryDark: '#93C5FD',
};

/**
 * Backward-compatible alias: screens and components that have not migrated to
 * `useThemedStyles` keep importing `colors` and render the light palette.
 */
export const colors: ThemeColors = lightColors;

function channelToLinear(channel: number): number {
  const srgb = channel / 255;
  return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
}

function relativeLuminance(hex: string): number {
  const value = hex.trim();
  const match = /^#([0-9a-fA-F]{6})$/.exec(value);
  if (!match) {
    throw new RangeError(`Expected a #RRGGBB colour, received "${hex}".`);
  }
  const digits = match[1];
  const red = channelToLinear(Number.parseInt(digits.slice(0, 2), 16));
  const green = channelToLinear(Number.parseInt(digits.slice(2, 4), 16));
  const blue = channelToLinear(Number.parseInt(digits.slice(4, 6), 16));
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

/** WCAG 2.x contrast ratio between two `#RRGGBB` colours (1–21). */
export function contrastRatio(a: string, b: string): number {
  const luminanceA = relativeLuminance(a);
  const luminanceB = relativeLuminance(b);
  const lighter = Math.max(luminanceA, luminanceB);
  const darker = Math.min(luminanceA, luminanceB);
  return (lighter + 0.05) / (darker + 0.05);
}

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32,
} as const;

export const radius = {
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  pill: 999,
} as const;

export const fontSize = {
  micro: 11,
  caption: 12,
  small: 13,
  body: 16,
  label: 15,
  heading: 20,
  title: 26,
  metric: 32,
} as const;

/**
 * Minimum interactive target (48 dp), derived from the body text size and two
 * generous spacing steps. Shared through `layout.touchTargetStyle` so the
 * primary screens and Settings cannot silently shrink their controls.
 */
export const minTouchTarget = fontSize.body + spacing.xxl;

/** Neutral shadow so the same elevation reads on both palettes. */
export const elevation = {
  shadowColor: '#000000',
  shadowOffset: { width: 0, height: 2 },
  shadowOpacity: 0.08,
  shadowRadius: 6,
  elevation: 3,
} as const;

/** Shared text weights for labels, headings and metrics. */
export const fontWeight = { regular: '400', medium: '500', semibold: '600', bold: '700' } as const;

/** Values taken from the supplied screen exports; semantic colors above remain accessible. */
export const designColors = {
  light: { canvas: '#F8F9FA', card: '#FFFFFF', inset: '#F1F5F9', text: '#0F172A', muted: '#64748B', border: 'rgba(0,0,0,0.08)', action: '#2563EB', growth: '#10B981', loss: '#EF4444' },
  dark: { canvas: '#090A0F', card: '#13151F', inset: '#0F1118', text: '#F1F5F9', muted: '#94A3B8', border: 'rgba(255,255,255,0.08)', action: '#3B82F6', growth: '#4EDEA3', loss: '#F87171' },
} as const;

export const tokens = {
  spacing: { ...spacing, section: 20, gutter: 16 },
  radii: { ...radius, card: 16, smallCard: 12 },
  type: {
    labelSmall: { fontSize: 11, lineHeight: 14, fontFamily: 'Inter-600', letterSpacing: 0.44 },
    label: { fontSize: 12, lineHeight: 16, fontFamily: 'Inter-600', letterSpacing: 0.24 },
    body: { fontSize: 14, lineHeight: 22, fontFamily: 'Inter-400' },
    headline: { fontSize: 20, lineHeight: 28, fontFamily: 'SpaceGrotesk-600', letterSpacing: -0.4 },
    metric: { fontSize: 32, lineHeight: 40, fontFamily: 'SpaceGrotesk-700', letterSpacing: -0.96 },
  },
  shadow: { card: elevation, darkHeader: { shadowColor: '#000000', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.6, shadowRadius: 12, elevation: 4 } },
} as const;
