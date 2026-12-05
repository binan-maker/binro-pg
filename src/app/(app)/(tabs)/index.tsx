import { Pressable, StyleSheet } from 'react-native';
import { router } from 'expo-router';

import {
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
import { useAccess, usePermissions } from '@/features/access';
import { FoundationOverviewCard } from '@/features/home/FoundationOverviewCard';
import { useTheme } from '@/hooks/use-theme';
import { APP_ROUTES } from '@/types/navigation';

export default function HomeScreen() {
  const { colors } = useTheme();
  const { activeProperty } = useAccess();
  const permissions = usePermissions();

  const headerSubtitle = activeProperty
    ? `${activeProperty.name} · ${activeProperty.role === 'owner' ? 'Owner' : 'Warden'}`
    : 'PG & Hostel Operations';

  return (
    <ScreenContainer
      hasBottomTabBar
      header={
        <ScreenHeader
          title="BinRo PG"
          subtitle={headerSubtitle}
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
      <SectionHeader
        title="Property Overview"
        subtitle={
          permissions.canManageProperty
            ? 'Active owner workspace for your PG property'
            : 'Active warden workspace for assigned PG operations'
        }
      />
      <FoundationOverviewCard />

      <SectionHeader
        title="Management & Oversight"
        subtitle={
          permissions.canManageStaff
            ? 'Reports, staff invitations, and property preferences'
            : 'Operational reports and account preferences'
        }
      />
      <SurfaceCard padded={false}>
        <ListRow
          title="Reports"
          subtitle={
            permissions.canViewAuditReports
              ? 'Monthly rent registers, occupancy summaries, and audit logs'
              : 'Monthly rent registers and occupancy summaries (audit logs owner-only)'
          }
          leadingIcon="reports"
          showChevron
          showDivider
          trailingAccessory={
            <StatusBadge
              label={permissions.canViewAuditReports ? 'Owner' : 'Operational'}
              tone={permissions.canViewAuditReports ? 'success' : 'info'}
            />
          }
          onPress={() => router.push(APP_ROUTES.REPORTS)}
        />

        {permissions.canManageStaff ? (
          <ListRow
            title="Staff & Wardens"
            subtitle="Invite wardens, track acceptance, and revoke pending access"
            leadingIcon="staff"
            showChevron
            showDivider
            trailingAccessory={<StatusBadge label="Owner" tone="success" />}
            onPress={() => router.push(APP_ROUTES.STAFF)}
          />
        ) : null}

        <ListRow
          title="Settings"
          subtitle="Account identity, active property switcher, and sign out"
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
