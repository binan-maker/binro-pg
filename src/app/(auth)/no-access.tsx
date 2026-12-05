import { useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { router } from 'expo-router';

import { ScreenContainer, ScreenHeader } from '@/components/layout';
import {
  AppButton,
  AppIcon,
  AppText,
  ErrorState,
  StatusBadge,
  SurfaceCard,
} from '@/components/ui';
import { Radii, Spacing } from '@/constants/theme';
import { useAccess } from '@/features/access';
import { formatIndianPhoneDisplay, useAuth } from '@/features/auth';
import { useOnboarding } from '@/features/onboarding';
import { useTheme } from '@/hooks/use-theme';
import { APP_ROUTES } from '@/types/navigation';

export default function NoAccessScreen() {
  const { colors } = useTheme();
  const { user, signOut } = useAuth();
  const {
    status: accessStatus,
    errorMessage: accessErrorMessage,
    errorCategory,
    isRefreshing,
    inactiveMembershipCount,
    archivedPropertyCount,
    refreshAccess,
  } = useAccess();
  const { status: onboardingStatus, refreshStatus: refreshOnboardingStatus } =
    useOnboarding();

  const [isSigningOut, setIsSigningOut] = useState(false);
  const busyRef = useRef(false);

  const handleRetryCheck = async () => {
    if (busyRef.current || isRefreshing || isSigningOut) {
      return;
    }
    busyRef.current = true;
    try {
      await Promise.all([
        refreshAccess({ forceFresh: true }),
        refreshOnboardingStatus(),
      ]);
    } finally {
      busyRef.current = false;
    }
  };

  const handleSignOut = async () => {
    if (busyRef.current || isSigningOut) {
      return;
    }
    busyRef.current = true;
    setIsSigningOut(true);
    try {
      await signOut();
    } finally {
      busyRef.current = false;
      setIsSigningOut(false);
    }
  };

  if (accessStatus === 'error') {
    return (
      <ScreenContainer
        header={
          <ScreenHeader
            title="BinRo PG"
            subtitle="Access verification unavailable"
            showBrandMark
          />
        }>
        <ErrorState
          title={
            errorCategory === 'config'
              ? 'Service configuration error'
              : 'Unable to verify property access'
          }
          message={
            accessErrorMessage ??
            'We could not verify your PG property access right now. Your protected workspace stays locked until access is confirmed.'
          }
          retryLabel={isRefreshing ? 'Checking...' : 'Retry Access Check'}
          onRetry={() => {
            void handleRetryCheck();
          }}
        />

        {user?.phone ? (
          <SurfaceCard subtle style={styles.accountSummary}>
            <AppText variant="caption" color="textSecondary">
              Signed In Mobile Number
            </AppText>
            <AppText variant="bodyMedium" color="textPrimary">
              {formatIndianPhoneDisplay(user.phone)}
            </AppText>
          </SurfaceCard>
        ) : null}

        <AppButton
          label="Sign Out"
          variant="outline"
          loading={isSigningOut}
          disabled={isSigningOut || isRefreshing}
          fullWidth
          onPress={() => {
            void handleSignOut();
          }}
        />
      </ScreenContainer>
    );
  }

  const hasOnlyArchivedProperties =
    archivedPropertyCount > 0 && inactiveMembershipCount === 0;
  const hasInactiveMembership = inactiveMembershipCount > 0;
  const canStartOwnerOnboarding =
    accessStatus === 'no_access' && onboardingStatus !== 'completed';

  let badgeLabel = 'No Active Property';
  let titleText = 'No active PG property assigned';
  let bodyText =
    'Your mobile number is signed in, but this account does not currently have active owner or warden access to any BinRo PG property.';

  if (hasInactiveMembership) {
    badgeLabel = 'Access Inactive';
    titleText = 'Warden access is not active';
    bodyText =
      'Your warden access has been revoked, suspended, or is waiting for verification. Ask the PG owner for a new invitation link or retry checking access.';
  } else if (hasOnlyArchivedProperties) {
    badgeLabel = 'Property Archived';
    titleText = 'No active PG property available';
    bodyText =
      'Your property records are currently archived and cannot be accessed in the operational workspace.';
  }

  return (
    <ScreenContainer
      header={
        <ScreenHeader
          title="BinRo PG"
          subtitle="Property access required"
          showBrandMark
        />
      }>
      <SurfaceCard style={styles.card}>
        <View style={styles.iconRow}>
          <View
            style={[
              styles.iconCircle,
              { backgroundColor: colors.warningSurface },
            ]}>
            <AppIcon name="lock" size="lg" color={colors.warning} />
          </View>
        </View>

        <View style={styles.headerBlock}>
          <StatusBadge label={badgeLabel} tone="warning" />
          <AppText variant="heading" color="textPrimary">
            {titleText}
          </AppText>
          <AppText variant="body" color="textSecondary">
            {bodyText}
          </AppText>
        </View>

        {user?.phone ? (
          <SurfaceCard subtle style={styles.accountSummary}>
            <AppText variant="caption" color="textSecondary">
              Signed In Mobile Number
            </AppText>
            <AppText variant="bodyMedium" color="textPrimary">
              {formatIndianPhoneDisplay(user.phone)}
            </AppText>
          </SurfaceCard>
        ) : null}

        <View style={styles.actionStack}>
          <AppButton
            label="Open Warden Invitation"
            leadingIcon="staff"
            disabled={isRefreshing || isSigningOut}
            fullWidth
            onPress={() => router.push(APP_ROUTES.INVITE)}
          />

          {canStartOwnerOnboarding ? (
            <AppButton
              label="Set Up New PG Property (Owner)"
              variant="outline"
              leadingIcon="building"
              disabled={isRefreshing || isSigningOut}
              fullWidth
              onPress={() => router.push(APP_ROUTES.OWNER_ONBOARDING)}
            />
          ) : null}

          <AppButton
            label={isRefreshing ? 'Checking Access...' : 'Retry Access Check'}
            variant="outline"
            leadingIcon="refresh"
            loading={isRefreshing}
            disabled={isRefreshing || isSigningOut}
            fullWidth
            onPress={() => {
              void handleRetryCheck();
            }}
          />

          <AppButton
            label="Sign Out"
            variant="ghost"
            loading={isSigningOut}
            disabled={isSigningOut || isRefreshing}
            fullWidth
            onPress={() => {
              void handleSignOut();
            }}
          />
        </View>
      </SurfaceCard>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: Spacing.lg,
  },
  iconRow: {
    alignItems: 'flex-start',
  },
  iconCircle: {
    width: 48,
    height: 48,
    borderRadius: Radii.full,
    justifyContent: 'center',
    alignItems: 'center',
  },
  headerBlock: {
    gap: Spacing.xs,
  },
  accountSummary: {
    gap: Spacing.xxs,
  },
  actionStack: {
    gap: Spacing.sm,
  },
});
