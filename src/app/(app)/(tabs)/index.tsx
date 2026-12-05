import { Pressable, StyleSheet } from 'react-native';
import { router } from 'expo-router';

import {
  FoundationBanner,
  ScreenContainer,
  ScreenHeader,
} from '@/components/layout';
import {
  AppIcon,
  ListRow,
  SectionHeader,
  StatusBadge,
  SurfaceCard,
} from '@/components/ui';
import { Radii, TouchTargets } from '@/constants/theme';
import { FoundationOverviewCard } from '@/features/home/FoundationOverviewCard';
import { useTheme } from '@/hooks/use-theme';
import { APP_ROUTES } from '@/types/navigation';

export default function HomeScreen() {
  const { colors } = useTheme();

  return (
    <ScreenContainer
      hasBottomTabBar
      header={
        <ScreenHeader
          title="BinRo PG"
          subtitle="PG & Hostel Operations"
          showBrandMark
          rightAction={
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Open Settings"
              onPress={() => router.push(APP_ROUTES.SETTINGS)}
              style={({ pressed }) => [
                styles.headerAction,
                {
                  backgroundColor: pressed ? colors.surfaceSubtle : 'transparent',
                },
              ]}>
              <AppIcon name="settings" size="lg" color={colors.textPrimary} />
            </Pressable>
          }
        />
      }>
      <FoundationBanner />

      <SectionHeader
        title="Property Overview"
        subtitle="Structural placeholder — no live property data connected"
      />
      <FoundationOverviewCard />

      <SectionHeader
        title="Management & Oversight"
        subtitle="Secondary screens for reports, staff, and configuration"
      />
      <SurfaceCard padded={false}>
        <ListRow
          title="Reports"
          subtitle="Monthly rent registers, occupancy summaries, and audit logs"
          leadingIcon="reports"
          showChevron
          showDivider
          trailingAccessory={<StatusBadge label="Planned" tone="neutral" />}
          onPress={() => router.push(APP_ROUTES.REPORTS)}
        />
        <ListRow
          title="Staff & Wardens"
          subtitle="Manage owner oversight, warden invites, and property access"
          leadingIcon="staff"
          showChevron
          showDivider
          trailingAccessory={<StatusBadge label="Planned" tone="neutral" />}
          onPress={() => router.push(APP_ROUTES.STAFF)}
        />
        <ListRow
          title="Settings"
          subtitle="App foundation status, UI component preview, and auth routes"
          leadingIcon="settings"
          showChevron
          onPress={() => router.push(APP_ROUTES.SETTINGS)}
        />
      </SurfaceCard>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  headerAction: {
    width: TouchTargets.minimum,
    height: TouchTargets.minimum,
    borderRadius: Radii.md,
    justifyContent: 'center',
    alignItems: 'center',
  },
});
