import { ColorPalette, ThemeColors, ThemeMode } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';

export interface ActiveTheme {
  mode: ThemeMode;
  isDark: boolean;
  colors: ColorPalette;
}

/**
 * Light mode is the Stage 01 target design mode.
 * Setting `allowSystemDark` to true in a later stage enables automatic dark mode
 * using the structured DarkPalette without component changes.
 */
export function useTheme(allowSystemDark = false): ActiveTheme {
  const systemScheme = useColorScheme();
  const mode: ThemeMode = allowSystemDark && systemScheme === 'dark' ? 'dark' : 'light';

  return {
    mode,
    isDark: mode === 'dark',
    colors: ThemeColors[mode],
  };
}
