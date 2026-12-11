import { Tabs } from 'expo-router/js-tabs';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppIcon } from '@/components/ui';
import {
  LayoutConstants,
  Spacing,
  TouchTargets,
  Typography,
} from '@/constants/theme';
import { useRouteGuards } from '@/features/access';
import { useTheme } from '@/hooks/use-theme';

export default function PrimaryTabsLayout() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const bottomInset = Math.max(insets.bottom, Spacing.xs);
  const guards = useRouteGuards();

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarHideOnKeyboard: true,
        tabBarAllowFontScaling: false,
        tabBarActiveTintColor: colors.tabActive,
        tabBarInactiveTintColor: colors.tabInactive,
        tabBarStyle: {
          backgroundColor: colors.tabBarBackground,
          borderTopColor: colors.tabBarBorder,
          borderTopWidth: LayoutConstants.borderWidth,
          height: TouchTargets.tabBarHeight + bottomInset,
          paddingTop: Spacing.xs,
          paddingBottom: bottomInset,
        },
        tabBarLabelStyle: {
          fontSize: Typography.badge.fontSize,
          lineHeight: Typography.badge.lineHeight,
          fontWeight: Typography.badge.fontWeight,
        },
        tabBarItemStyle: {
          minHeight: TouchTargets.minimum,
        },
      }}>
      <Tabs.Protected
        guard={guards.canAccessWardenRoutes}
        redirectTo={guards.wardenRedirectTo}>
        <Tabs.Screen
          name="index"
          options={{
            title: 'Home',
            tabBarIcon: ({ color }) => (
              <AppIcon name="home" size="lg" color={color} />
            ),
          }}
        />
        <Tabs.Screen
          name="rooms"
          options={{
            title: 'Rooms',
            tabBarIcon: ({ color }) => (
              <AppIcon name="rooms" size="lg" color={color} />
            ),
          }}
        />
        <Tabs.Screen
          name="tenants"
          options={{
            title: 'Tenants',
            tabBarIcon: ({ color }) => (
              <AppIcon name="tenants" size="lg" color={color} />
            ),
          }}
        />
        <Tabs.Screen
          name="payments"
          options={{
            title: 'Payments',
            tabBarIcon: ({ color }) => (
              <AppIcon name="payments" size="lg" color={color} />
            ),
          }}
        />
      </Tabs.Protected>
    </Tabs>
  );
}
