import { Platform } from 'react-native';

export type ThemeMode = 'light' | 'dark';

export interface ColorPalette {
  // Brand
  primary: string;
  primaryPressed: string;
  primarySurface: string;
  primaryBorder: string;
  onPrimary: string;

  secondary: string;
  secondarySurface: string;
  onSecondary: string;

  // Surfaces & Backgrounds
  background: string;
  surface: string;
  surfaceSubtle: string;
  surfaceSelected: string;
  overlayBackdrop: string;

  // Typography
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  textInverse: string;

  // Borders & Dividers
  border: string;
  borderStrong: string;
  divider: string;

  // Semantic States
  success: string;
  successSurface: string;
  successBorder: string;

  warning: string;
  warningSurface: string;
  warningBorder: string;

  error: string;
  errorSurface: string;
  errorBorder: string;

  info: string;
  infoSurface: string;
  infoBorder: string;

  // Navigation
  tabBarBackground: string;
  tabBarBorder: string;
  tabActive: string;
  tabInactive: string;
}

export const LightPalette: ColorPalette = {
  primary: '#0F5C63',
  primaryPressed: '#0B464C',
  primarySurface: '#E6F2F3',
  primaryBorder: '#B7D9DC',
  onPrimary: '#FFFFFF',

  secondary: '#334E68',
  secondarySurface: '#EEF2F6',
  onSecondary: '#FFFFFF',

  background: '#F6F8F9',
  surface: '#FFFFFF',
  surfaceSubtle: '#EFF3F5',
  surfaceSelected: '#E2EBEF',
  overlayBackdrop: 'rgba(16, 32, 39, 0.45)',

  textPrimary: '#102027',
  textSecondary: '#4E606B',
  textMuted: '#72848E',
  textInverse: '#FFFFFF',

  border: '#DCE4E8',
  borderStrong: '#BFCAD0',
  divider: '#E8EEF1',

  success: '#166534',
  successSurface: '#ECFDF3',
  successBorder: '#BBF7D0',

  warning: '#92400E',
  warningSurface: '#FFFBEB',
  warningBorder: '#FDE68A',

  error: '#B91C1C',
  errorSurface: '#FEF2F2',
  errorBorder: '#FECACA',

  info: '#1E4E8C',
  infoSurface: '#EFF6FF',
  infoBorder: '#BFDBFE',

  tabBarBackground: '#FFFFFF',
  tabBarBorder: '#DCE4E8',
  tabActive: '#0F5C63',
  tabInactive: '#5C6F7A',
};

/**
 * Dark mode tokens are defined now so dark mode can be enabled
 * in a later stage without refactoring component styles.
 */
export const DarkPalette: ColorPalette = {
  primary: '#3FA7B0',
  primaryPressed: '#2E8D95',
  primarySurface: '#123337',
  primaryBorder: '#1F4F54',
  onPrimary: '#08181A',

  secondary: '#829AB1',
  secondarySurface: '#1E2933',
  onSecondary: '#0E1720',

  background: '#0F1518',
  surface: '#172025',
  surfaceSubtle: '#1E2A30',
  surfaceSelected: '#26353D',
  overlayBackdrop: 'rgba(0, 0, 0, 0.65)',

  textPrimary: '#F1F5F7',
  textSecondary: '#B3C0C7',
  textMuted: '#8897A0',
  textInverse: '#102027',

  border: '#2A3840',
  borderStrong: '#3B4D57',
  divider: '#233037',

  success: '#4ADE80',
  successSurface: '#0F291A',
  successBorder: '#1B4B2E',

  warning: '#FBBF24',
  warningSurface: '#2B210B',
  warningBorder: '#523C12',

  error: '#F87171',
  errorSurface: '#2D1414',
  errorBorder: '#5C2222',

  info: '#60A5FA',
  infoSurface: '#132238',
  infoBorder: '#23406B',

  tabBarBackground: '#172025',
  tabBarBorder: '#2A3840',
  tabActive: '#3FA7B0',
  tabInactive: '#93A3AC',
};

export const ThemeColors: Record<ThemeMode, ColorPalette> = {
  light: LightPalette,
  dark: DarkPalette,
};

export const Fonts = Platform.select({
  ios: {
    sans: 'System',
    mono: 'Menlo',
  },
  android: {
    sans: 'sans-serif',
    mono: 'monospace',
  },
  default: {
    sans: 'System',
    mono: 'monospace',
  },
});

export const Spacing = {
  xxs: 2,
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  xxxl: 32,
  screenPadding: 16,
  sectionGap: 24,
} as const;

export const Radii = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  full: 9999,
} as const;

export const Typography = {
  display: {
    fontSize: 28,
    lineHeight: 34,
    fontWeight: '700' as const,
  },
  title: {
    fontSize: 22,
    lineHeight: 28,
    fontWeight: '700' as const,
  },
  heading: {
    fontSize: 18,
    lineHeight: 24,
    fontWeight: '600' as const,
  },
  subheading: {
    fontSize: 16,
    lineHeight: 22,
    fontWeight: '600' as const,
  },
  body: {
    fontSize: 15,
    lineHeight: 22,
    fontWeight: '400' as const,
  },
  bodyMedium: {
    fontSize: 15,
    lineHeight: 22,
    fontWeight: '500' as const,
  },
  label: {
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '600' as const,
  },
  caption: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '400' as const,
  },
  badge: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '600' as const,
  },
  mono: {
    fontFamily: Fonts.mono,
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '500' as const,
  },
} as const;

export type TypographyVariant = keyof typeof Typography;

export const IconSizes = {
  xs: 16,
  sm: 18,
  md: 20,
  lg: 24,
  xl: 32,
  emptyState: 36,
} as const;

export type IconSizeToken = keyof typeof IconSizes;

export const TouchTargets = {
  minimum: 48,
  buttonHeight: 48,
  compactButtonHeight: 40,
  inputHeight: 48,
  listRowMinHeight: 56,
  tabBarHeight: 64,
} as const;

export const LayoutConstants = {
  maxReadableWidth: 640,
  borderWidth: 1,
} as const;

export const TabularNumericStyle = {
  fontVariant: ['tabular-nums'] as ('tabular-nums')[],
};
