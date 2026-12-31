/**
 * Below are the colors that are used in the app. The colors are defined in the light and dark mode.
 * There are many other ways to style your app. For example, [Nativewind](https://www.nativewind.dev/), [Tamagui](https://tamagui.dev/), [unistyles](https://unistyl.es/), etc.
 */

import '@/global.css';

import { Platform } from 'react-native';

const lightPalette = {
  // Primary brand colours
  primary: '#2563EB',
  primaryAccent: '#3974E8',
  primaryLight: '#75A7F5',
  primaryMuted: '#EAF2FF',
  primaryBorder: '#CFE0FC',
  primarySoftAlpha: 'rgba(37, 99, 235, 0.10)',

  // Background and surfaces
  background: '#F5F7FC',
  surface: '#FFFFFF',
  backgroundElement: '#EEF2F8',
  backgroundSelected: '#EAF2FF',

  // Typography
  text: '#111827',
  textSecondary: '#475569',
  textMuted: '#64748B',
  textDisabled: '#94A3B8',

  // Borders
  border: '#E5E7EB',
  outline: '#BFC5CE',
  borderStrong: '#CBD5E1',

  // Success / Green
  success: '#16A36A',
  successText: '#0F7A4D',
  successMuted: '#E8F7F0',
  successBorder: '#B8E6CF',

  // Error / Red
  expense: '#E5484D',
  expenseText: '#C81E2C',
  expenseMuted: '#FDECEC',
  expenseBorder: '#F8B8BC',

  // Warning / Amber
  due: '#B45309',
  dueMuted: '#FEF3C7',
  dueBorder: '#F3D28B',

  // Overlays and shadows
  scrim: 'rgba(15, 23, 42, 0.28)',
  shadow: '#0F172A',
} as const;

export const Colors = {
  light: lightPalette,
  dark: lightPalette,
} as const;

export type ThemeColor = keyof typeof Colors.light;

/**
 * Shared BinRo PG branded translucent background tokens (single source of truth).
 * Derived directly from the Home Screen gradient: Colors.light.primaryAccent (#3974E8)
 * at 0.28 opacity transitioning smoothly into pure white (#FFFFFF).
 */
export const BrandedBackground = {
  color: lightPalette.primaryAccent,
  baseColor: lightPalette.surface,
  topOpacity: 0.28,
  joinOpacity: 0.28 * 0.35,
  bodyFadeHeight: 112,
  screenFadeHeight: 260,
  scrolledEdgeHeight: 18,
} as const;

export const Fonts = Platform.select({
  ios: {
    /** iOS `UIFontDescriptorSystemDesignDefault` */
    sans: 'system-ui',
    /** iOS `UIFontDescriptorSystemDesignSerif` */
    serif: 'ui-serif',
    /** iOS `UIFontDescriptorSystemDesignRounded` */
    rounded: 'ui-rounded',
    /** iOS `UIFontDescriptorSystemDesignMonospaced` */
    mono: 'ui-monospace',
  },
  default: {
    sans: 'normal',
    serif: 'serif',
    rounded: 'normal',
    mono: 'monospace',
  },
  web: {
    sans: 'var(--font-display)',
    serif: 'var(--font-serif)',
    rounded: 'var(--font-rounded)',
    mono: 'var(--font-mono)',
  },
});

export const Spacing = {
  half: 2,
  one: 4,
  two: 8,
  three: 16,
  four: 24,
  five: 32,
  six: 64,
} as const;

export const Radius = {
  sm: 8,
  md: 12,
  lg: 14,
  xl: 16,
  card: 18,
  modal: 20,
  sheet: 28,
  pill: 999,
} as const;

/** Shared outer border standard matching the Home Screen This Month Due card. */
export const SurfaceOutline = {
  borderWidth: 1,
  borderColor: lightPalette.outline,
} as const;

export const Typography = {
  screenHeading: { fontSize: 22, lineHeight: 28, fontWeight: '600' as const, letterSpacing: -0.25 },
  pageTitle: { fontSize: 20, lineHeight: 25, fontWeight: '600' as const, letterSpacing: -0.2 },
  sectionHeading: { fontSize: 18, lineHeight: 23, fontWeight: '500' as const },
  cardHeading: { fontSize: 15, lineHeight: 20, fontWeight: '600' as const },
  body: { fontSize: 14.5, lineHeight: 21, fontWeight: '400' as const },
  metricValue: { fontSize: 19, lineHeight: 23, fontWeight: '600' as const, fontVariant: ['tabular-nums'] as ('tabular-nums')[] },
  formLabel: { fontSize: 13.5, lineHeight: 18, fontWeight: '600' as const },
  inputText: { fontSize: 15, lineHeight: 20, fontWeight: '400' as const },
  supporting: { fontSize: 12.5, lineHeight: 17.5, fontWeight: '400' as const },
  meta: { fontSize: 11.5, lineHeight: 15.5, fontWeight: '500' as const },
  button: { fontSize: 15, lineHeight: 20, fontWeight: '600' as const },
  tabLabel: { fontSize: 12, lineHeight: 16, fontWeight: '500' as const },
} as const;

export const BottomTabInset = Platform.select({ ios: 50, android: 80 }) ?? 0;
export const MaxContentWidth = 800;
