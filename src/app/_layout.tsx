import { DefaultTheme, ThemeProvider, type Theme } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';

import { AnimatedSplashOverlay } from '@/components/animated-icon';
import AppTabs from '@/components/app-tabs';
import { Colors } from '@/constants/theme';
import { PropertyProvider } from '@/context/property-context';

SplashScreen.preventAutoHideAsync();

const binroLightTheme: Theme = {
  ...DefaultTheme,
  colors: {
    ...DefaultTheme.colors,
    primary: Colors.light.primary,
    background: Colors.light.background,
    card: Colors.light.surface,
    text: Colors.light.text,
    border: Colors.light.border,
  },
};

export default function RootLayout() {
  return (
    <ThemeProvider value={binroLightTheme}>
      <PropertyProvider>
        <StatusBar style="dark" />
        <AnimatedSplashOverlay />
        <AppTabs />
      </PropertyProvider>
    </ThemeProvider>
  );
}
