import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshControl } from 'react-native';

import { ScreenContainer, ScreenHeader } from '@/components/layout';
import {
  AppButton,
  ConfirmDialog,
  ListRow,
  SectionHeader,
  StatusBadge,
  SurfaceCard,
} from '@/components/ui';
import {
  PropertySwitcherCard,
  useAccess,
  usePermissions,
} from '@/features/access';
import { formatIndianPhoneDisplay, useAuth } from '@/features/auth';
import { useOnboarding } from '@/features/onboarding';
import { useOwnership } from '@/features/ownership';
import {
  type OwnerProfileSnapshot,
  createOwnerProfileController,
  resolveSingletonSettingsAdapter,
} from '@/features/settings';
import { useTheme } from '@/hooks/use-theme';
import { getPublicAppConfig } from '@/lib/config';
import { APP_ROUTES } from '@/types/navigation';

export default function SettingsScreen() {
  const { colors } = useTheme();
  const config = getPublicAppConfig();
  const { user, isAuthenticated, signOut } = useAuth();
  const {
    status: accessStatus,
    activeProperty,
    properties,
    archivedPropertyCount,
    isRefreshing,
    refreshAccess,
  } = useAccess();
  const permissions = usePermissions();
  const { data: onboardingData } = useOnboarding();
  const {
    hasPendingTransfer: hasPendingIncomingTransfer,
    transfers: pendingIncomingTransfers,
    refreshPendingTransfers,
  } = useOwnership();

  const [profileController] = useState(() =>
    createOwnerProfileController({
      resolveAdapter: resolveSingletonSettingsAdapter,
    })
  );
  const [profileSnapshot, setProfileSnapshot] = useState<OwnerProfileSnapshot>(
    () => profileController.getSnapshot()
  );

  const [showSignOutConfirm, setShowSignOutConfirm] = useState(false);
  const [isSigningOut, setIsSigningOut] = useState(false);
  const [isRefreshingPull, setIsRefreshingPull] = useState(false);
  const busyRef = useRef(false);
  const wasBlurredRef = useRef(false);

  useEffect(() => {
    const unsubscribe = profileController.subscribe((next) => {
      setProfileSnapshot(next);
    });
    return () => {
      unsubscribe();
      profileController.dispose();
    };
  }, [profileController]);

  const currentUserId = isAuthenticated ? (user?.id ?? null) : null;

  useEffect(() => {
    profileController.setUser(currentUserId);
  }, [currentUserId, profileController]);

  useFocusEffect(
    useCallback(() => {
      if (wasBlurredRef.current && currentUserId) {
        wasBlurredRef.current = false;
        void profileController.refreshProfile();
      }
      return () => {
        wasBlurredRef.current = true;
      };
    }, [currentUserId, profileController])
  );

  const isActiveOwner =
    accessStatus === 'owner' &&
    permissions.canManageProperty &&
    activeProperty?.role === 'owner' &&
    activeProperty.status === 'active';

  const handlePullRefresh = useCallback(async () => {
    if (isSigningOut) {
      return;
    }
    setIsRefreshingPull(true);
    try {
      await Promise.all([
        refreshAccess({ forceFresh: true }),
        refreshPendingTransfers(),
        currentUserId
          ? profileController.refreshProfile()
          : Promise.resolve(),
      ]);
    } finally {
      setIsRefreshingPull(false);
    }
  }, [
    currentUserId,
    isSigningOut,
    profileController,
    refreshAccess,
    refreshPendingTransfers,
  ]);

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

  const resolvedFullName =
    profileSnapshot.profile?.fullName?.trim() ||
    onboardingData?.fullName?.trim() ||
    null;

  const phoneDisplay = user?.phone
    ? formatIndianPhoneDisplay(user.phone)
    : profileSnapshot.profile?.phoneE164
      ? formatIndianPhoneDisplay(profileSnapshot.profile.phoneE164)
      : onboardingData?.phoneE164
        ? formatIndianPhoneDisplay(onboardingData.phoneE164)
        : 'Verified';

  const activePropertyLocation = [activeProperty?.city, activeProperty?.state]
    .filter((value): value is string => Boolean(value && value.trim().length > 0))
    .join(', ');

  const activePropertySubtitle = activeProperty
    ? [
        activePropertyLocation || null,
        properties.length > 1
          ? `${properties.length} active properties`
          : 'Active workspace',
      ]
        .filter((part): part is string => Boolean(part))
        .join(' · ')
    : 'No active property selected';

  return (
    <ScreenContainer
      header={
        <ScreenHeader
          title="Settings"
          subtitle="Account, property & multi-property management"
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
      }
      refreshControl={
        <RefreshControl
          refreshing={isRefreshingPull}
          onRefresh={() => {
            void handlePullRefresh();
          }}
          tintColor={colors.primary}
          colors={[colors.primary]}
        />
      }>
      <SectionHeader
        title="Account"
        subtitle="Verified mobile identity and active permissions"
      />
      <SurfaceCard padded={false}>
        {isActiveOwner ? (
          <ListRow
            title="Owner Profile"
            subtitle={
              resolvedFullName
                ? `${resolvedFullName} · Tap to edit full name`
                : 'Add or update your full name'
            }
            leadingIcon="person"
            showChevron
            showDivider
            onPress={() => router.push(APP_ROUTES.SETTINGS_PROFILE)}
          />
        ) : resolvedFullName ? (
          <ListRow
            title="Full Name"
            subtitle="Read-only account name"
            leadingIcon="person"
            trailingText={resolvedFullName}
            showDivider
          />
        ) : null}
        <ListRow
          title="Mobile Number"
          subtitle="Authenticated via SMS OTP"
          leadingIcon="lock"
          leadingBadgeTone="neutral"
          trailingText={phoneDisplay}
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

      <SectionHeader
        title="Property"
        subtitle={
          isActiveOwner
            ? 'Configure, switch, add, archive, or restore your PG properties'
            : 'Active PG property assigned to your account'
        }
      />
      <SurfaceCard padded={false}>
        <ListRow
          title={activeProperty?.name ?? 'No Active Property'}
          subtitle={activePropertySubtitle}
          leadingIcon="building"
          trailingAccessory={
            activeProperty ? (
              <StatusBadge label={activeProperty.currencyCode} tone="neutral" />
            ) : undefined
          }
          showDivider={isActiveOwner}
        />

        {isActiveOwner ? (
          <>
            <ListRow
              title="Edit & Archive Property"
              subtitle="Update name, address, or archive this property"
              leadingIcon="settings"
              showChevron
              showDivider
              onPress={() => router.push(APP_ROUTES.SETTINGS_EDIT_PROPERTY)}
            />
            <ListRow
              title="Add Another Property"
              subtitle="Create an additional PG property under your account"
              leadingIcon="add"
              showChevron
              showDivider
              onPress={() => router.push(APP_ROUTES.SETTINGS_ADD_PROPERTY)}
            />
            <ListRow
              title="Archived Properties"
              subtitle="Review and reactivate archived properties"
              leadingIcon="schedule"
              leadingBadgeTone="neutral"
              trailingAccessory={
                archivedPropertyCount > 0 ? (
                  <StatusBadge
                    label={`${archivedPropertyCount} Archived`}
                    tone="warning"
                  />
                ) : undefined
              }
              showChevron
              showDivider
              onPress={() =>
                router.push(APP_ROUTES.SETTINGS_ARCHIVED_PROPERTIES)
              }
            />
            <ListRow
              title="Business Ownership Transfer"
              subtitle="Transfer business and linked properties to a new owner"
              leadingIcon="shield"
              showChevron
              trailingAccessory={<StatusBadge label="Owner" tone="success" />}
              onPress={() =>
                router.push(APP_ROUTES.SETTINGS_OWNERSHIP_TRANSFER)
              }
            />
          </>
        ) : null}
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
            subtitle="Manage active wardens and invitations"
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
          showDivider={hasPendingIncomingTransfer}
          onPress={() => router.push(APP_ROUTES.INVITE)}
        />
        {hasPendingIncomingTransfer ? (
          <ListRow
            title="Incoming Ownership Transfers"
            subtitle="Review and accept business ownership offered to your number"
            leadingIcon="building"
            showChevron
            trailingAccessory={
              <StatusBadge
                label={`${pendingIncomingTransfers.length} Pending`}
                tone="warning"
              />
            }
            onPress={() => router.push(APP_ROUTES.INCOMING_OWNERSHIP_TRANSFER)}
          />
        ) : null}
      </SurfaceCard>

      <SectionHeader
        title="Application"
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
