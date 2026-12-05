import { useRef, useState } from 'react';
import { router } from 'expo-router';

import {
  ScreenContainer,
  ScreenHeader,
} from '@/components/layout';
import {
  AppButton,
  ConfirmDialog,
  ListRow,
  SectionHeader,
  StatusBadge,
  SurfaceCard,
} from '@/components/ui';
import { PropertySwitcherCard, useAccess, usePermissions } from '@/features/access';
import { formatIndianPhoneDisplay, useAuth } from '@/features/auth';
import { useOnboarding } from '@/features/onboarding';
import { getPublicAppConfig } from '@/lib/config';
import { APP_ROUTES } from '@/types/navigation';

export default function SettingsScreen() {
  const config = getPublicAppConfig();
  const { user, signOut } = useAuth();
  const {
    activeProperty,
    properties,
    isRefreshing,
    refreshAccess,
  } = useAccess();
  const permissions = usePermissions();
  const { data: onboardingData } = useOnboarding();

  const [showSignOutConfirm, setShowSignOutConfirm] = useState(false);
  const [isSigningOut, setIsSigningOut] = useState(false);
  const busyRef = useRef(false);

  const handleConfirmSignOut = async () => {
    if (busyRef.current || isSigningOut) {
      return;
    }
    setShowSignOutConfirm(false);
    busyRef.current = true;
    setIsSigningOut(true);
    try {
      await signOut();
    } finally {
      busyRef.current = false;
      setIsSigningOut(false);
    }
  };

  return (
    <ScreenContainer
      header={
        <ScreenHeader
          title="Settings"
          subtitle="Account, active property & role access"
          showBack
          rightAction={
            activeProperty ? (
              <StatusBadge
                label={activeProperty.role === 'owner' ? 'Owner' : 'Warden'}
                tone={activeProperty.role === 'owner' ? 'success' : 'info'}
              />
            ) : undefined
          }
        />
      }>
      <SectionHeader
        title="Account & Role"
        subtitle="Verified mobile identity and active property permissions"
      />
      <SurfaceCard padded={false}>
        <ListRow
          title="Mobile Number"
          subtitle="Authenticated via SMS OTP"
          leadingIcon="person"
          trailingText={
            user?.phone
              ? formatIndianPhoneDisplay(user.phone)
              : onboardingData?.phoneE164
                ? formatIndianPhoneDisplay(onboardingData.phoneE164)
                : 'Verified'
          }
          showDivider
        />
        <ListRow
          title="Active Property"
          subtitle={
            properties.length > 1
              ? `${properties.length} authorized properties`
              : 'Currently active workspace'
          }
          leadingIcon="building"
          trailingText={activeProperty?.name ?? 'None'}
          showDivider
        />
        <ListRow
          title="Current Role"
          subtitle={
            permissions.canManageProperty
              ? 'Full owner permissions on this property'
              : 'Operational warden permissions on this property'
          }
          leadingIcon="shield"
          trailingAccessory={
            <StatusBadge
              label={permissions.role === 'owner' ? 'Owner' : 'Warden'}
              tone={permissions.role === 'owner' ? 'success' : 'info'}
            />
          }
          showDivider
        />
        <ListRow
          title="Refresh Permissions"
          subtitle="Re-verify active property access from server"
          leadingIcon="refresh"
          trailingAccessory={
            <StatusBadge
              label={isRefreshing ? 'Checking...' : 'Verified'}
              tone={isRefreshing ? 'info' : 'success'}
            />
          }
          onPress={() => {
            if (!isRefreshing) {
              void refreshAccess({ forceFresh: true });
            }
          }}
        />
      </SurfaceCard>

      <PropertySwitcherCard />

      <SectionHeader
        title="Workspace Shortcuts"
        subtitle="Screens permitted for your active role"
      />
      <SurfaceCard padded={false}>
        <ListRow
          title="Reports"
          subtitle={
            permissions.canViewAuditReports
              ? 'Collection registers, occupancy, and audit logs'
              : 'Collection registers and occupancy summaries'
          }
          leadingIcon="reports"
          showChevron
          showDivider
          onPress={() => router.push(APP_ROUTES.REPORTS)}
        />
        {permissions.canManageStaff ? (
          <ListRow
            title="Staff & Wardens"
            subtitle="Invite wardens and manage property invitations"
            leadingIcon="staff"
            showChevron
            showDivider
            trailingAccessory={<StatusBadge label="Owner" tone="success" />}
            onPress={() => router.push(APP_ROUTES.STAFF)}
          />
        ) : null}
        <ListRow
          title="Accept Warden Invitation"
          subtitle="Enter or open an invitation link for another property"
          leadingIcon="add"
          showChevron
          onPress={() => router.push(APP_ROUTES.INVITE)}
        />
      </SurfaceCard>

      <SectionHeader
        title="Application Info"
        subtitle="Installed build details"
      />
      <SurfaceCard padded={false}>
        <ListRow
          title="Application"
          subtitle={config.productLabel}
          leadingIcon="building"
          trailingText={config.appName}
          showDivider
        />
        <ListRow
          title="Backend & Security"
          subtitle={config.backendNotice}
          leadingIcon="shield"
          showDivider
        />
        <ListRow
          title="Version"
          subtitle="Primary launch target: Android"
          leadingIcon="info"
          trailingText={`v${config.version}`}
        />
      </SurfaceCard>

      <AppButton
        label="Sign Out"
        variant="danger"
        loading={isSigningOut}
        disabled={isSigningOut}
        fullWidth
        onPress={() => setShowSignOutConfirm(true)}
      />

      <ConfirmDialog
        visible={showSignOutConfirm}
        title="Sign Out of BinRo PG?"
        message="You will need to verify your Indian mobile number with an SMS OTP code to sign back in."
        confirmLabel="Sign Out"
        cancelLabel="Stay Signed In"
        destructive
        icon="warning"
        onConfirm={() => {
          void handleConfirmSignOut();
        }}
        onCancel={() => setShowSignOutConfirm(false)}
      />
    </ScreenContainer>
  );
}
