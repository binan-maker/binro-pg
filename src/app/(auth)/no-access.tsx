import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { router } from 'expo-router';

import { ScreenContainer, ScreenHeader } from '@/components/layout';
import {
  AppButton,
  AppIcon,
  AppText,
  ConfirmDialog,
  ErrorState,
  StatusBadge,
  SurfaceCard,
} from '@/components/ui';
import { LayoutConstants, Radii, Spacing } from '@/constants/theme';
import { useAccess } from '@/features/access';
import { formatIndianPhoneDisplay, useAuth } from '@/features/auth';
import { useOnboarding } from '@/features/onboarding';
import { useOwnership } from '@/features/ownership';
import {
  type OwnedPropertyRecord,
  type PropertyManagementSnapshot,
  createPropertyManagementController,
  formatPropertyAddressSummary,
  resolveSingletonSettingsAdapter,
} from '@/features/settings';
import { useTheme } from '@/hooks/use-theme';
import { APP_ROUTES } from '@/types/navigation';

export default function NoAccessScreen() {
  const { colors } = useTheme();
  const { user, isAuthenticated, signOut } = useAuth();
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
  const {
    hasPendingTransfer: hasPendingIncomingTransfer,
    refreshPendingTransfers,
  } = useOwnership();

  const [controller] = useState(() =>
    createPropertyManagementController({
      resolveAdapter: resolveSingletonSettingsAdapter,
    })
  );
  const [propertySnapshot, setPropertySnapshot] =
    useState<PropertyManagementSnapshot>(() => controller.getSnapshot());

  const [isSigningOut, setIsSigningOut] = useState(false);
  const [confirmReactivateTarget, setConfirmReactivateTarget] =
    useState<OwnedPropertyRecord | null>(null);
  const busyRef = useRef(false);

  useEffect(() => {
    const unsubscribe = controller.subscribe((next) => {
      setPropertySnapshot(next);
    });
    return () => {
      unsubscribe();
      controller.dispose();
    };
  }, [controller]);

  const shouldCheckOwnedArchived =
    isAuthenticated &&
    Boolean(user?.id) &&
    accessStatus === 'no_access' &&
    archivedPropertyCount > 0;

  useEffect(() => {
    if (shouldCheckOwnedArchived && user?.id) {
      controller.setContext({
        userId: user.id,
        activePropertyId: null,
        canManageActiveProperty: false,
        canCreateProperty: false,
        loadCurrentProperty: false,
        loadArchivedProperties: true,
      });
    } else {
      controller.setContext({
        userId: null,
        activePropertyId: null,
        canManageActiveProperty: false,
        canCreateProperty: false,
        loadCurrentProperty: false,
        loadArchivedProperties: false,
      });
    }
  }, [controller, shouldCheckOwnedArchived, user?.id]);

  // Scope any pending confirmation strictly to the currently loaded owned list.
  const activeConfirmTarget =
    confirmReactivateTarget &&
    propertySnapshot.archivedProperties.some(
      (item) =>
        item.id === confirmReactivateTarget.id &&
        item.ownerUserId === user?.id
    )
      ? confirmReactivateTarget
      : null;

  const isReactivating = propertySnapshot.mutatingStatusPropertyId !== null;
  const ownedArchivedProperties = propertySnapshot.archivedProperties.filter(
    (item) => Boolean(user?.id) && item.ownerUserId === user?.id
  );

  const handleRetryCheck = async () => {
    if (busyRef.current || isRefreshing || isSigningOut || isReactivating) {
      return;
    }
    busyRef.current = true;
    try {
      await Promise.all([
        refreshAccess({ forceFresh: true }),
        refreshOnboardingStatus(),
        refreshPendingTransfers(),
        shouldCheckOwnedArchived
          ? controller.refreshArchivedProperties()
          : Promise.resolve(),
      ]);
    } finally {
      busyRef.current = false;
    }
  };

  const handleConfirmReactivate = async () => {
    const target = activeConfirmTarget;
    setConfirmReactivateTarget(null);
    if (!target || busyRef.current || isSigningOut || isReactivating) {
      return;
    }
    busyRef.current = true;
    try {
      const outcome = await controller.reactivateProperty(target.id);
      if (outcome.ok) {
        try {
          await refreshAccess({
            forceFresh: true,
            preferredPropertyId: outcome.property.id,
          });
        } catch {
          // Confirmed DB reactivation remains authoritative.
        }
      }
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
  const hasOwnedArchived = ownedArchivedProperties.length > 0;
  const canStartOwnerOnboarding =
    accessStatus === 'no_access' &&
    onboardingStatus !== 'completed' &&
    !hasOwnedArchived;

  let badgeLabel = 'No Active Property';
  let titleText = 'No active PG property assigned';
  let bodyText =
    'Your mobile number is signed in, but this account does not currently have active owner or warden access to any BinRo PG property.';

  if (hasOwnedArchived) {
    badgeLabel = 'Property Archived';
    titleText = 'All owned properties are archived';
    bodyText =
      'Your PG properties are currently archived with all historical records preserved. Reactivate a property below to resume access to your workspace.';
  } else if (hasInactiveMembership) {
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

  const feedback = propertySnapshot.feedback;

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

        {feedback ? (
          <View
            style={[
              styles.feedbackBanner,
              {
                backgroundColor:
                  feedback.tone === 'success'
                    ? colors.successSurface
                    : feedback.tone === 'warning'
                      ? colors.warningSurface
                      : feedback.tone === 'info'
                        ? colors.infoSurface
                        : colors.errorSurface,
                borderColor:
                  feedback.tone === 'success'
                    ? colors.successBorder
                    : feedback.tone === 'warning'
                      ? colors.warningBorder
                      : feedback.tone === 'info'
                        ? colors.infoBorder
                        : colors.errorBorder,
              },
            ]}>
            <AppIcon
              name={
                feedback.tone === 'success'
                  ? 'check'
                  : feedback.tone === 'warning'
                    ? 'warning'
                    : feedback.tone === 'info'
                      ? 'info'
                      : 'error'
              }
              size="sm"
              color={
                feedback.tone === 'success'
                  ? colors.success
                  : feedback.tone === 'warning'
                    ? colors.warning
                    : feedback.tone === 'info'
                      ? colors.info
                      : colors.error
              }
            />
            <AppText
              variant="caption"
              color="textPrimary"
              style={styles.feedbackText}>
              {feedback.message}
            </AppText>
          </View>
        ) : null}

        {shouldCheckOwnedArchived &&
        propertySnapshot.archivedLoadStatus === 'error' &&
        propertySnapshot.archivedError ? (
          <SurfaceCard subtle style={styles.archivedErrorBox}>
            <AppText variant="caption" color="error">
              {propertySnapshot.archivedError}
            </AppText>
            <AppButton
              label="Retry Checking Archived Properties"
              variant="outline"
              size="sm"
              disabled={isRefreshing || isReactivating || isSigningOut}
              onPress={() => {
                void controller.refreshArchivedProperties();
              }}
            />
          </SurfaceCard>
        ) : null}

        {hasOwnedArchived ? (
          <View style={styles.archivedSection}>
            <View style={styles.archivedHeader}>
              <AppText variant="label" color="textPrimary">
                Your Archived Properties
              </AppText>
              <StatusBadge
                label={`${ownedArchivedProperties.length} Archived`}
                tone="warning"
              />
            </View>

            {ownedArchivedProperties.map((property) => {
              const isItemMutating =
                propertySnapshot.mutatingStatusPropertyId === property.id;
              return (
                <SurfaceCard
                  key={property.id}
                  subtle
                  style={styles.archivedCard}>
                  <View style={styles.archivedCardHeader}>
                    <View style={styles.archivedCardText}>
                      <AppText variant="subheading" color="textPrimary">
                        {property.name}
                      </AppText>
                      <AppText variant="caption" color="textSecondary">
                        {formatPropertyAddressSummary(property)}
                      </AppText>
                    </View>
                    <StatusBadge label="Archived" tone="warning" />
                  </View>
                  <AppButton
                    label={
                      isItemMutating
                        ? 'Reactivating...'
                        : 'Reactivate Property'
                    }
                    leadingIcon="refresh"
                    loading={isItemMutating}
                    disabled={isReactivating || isRefreshing || isSigningOut}
                    fullWidth
                    onPress={() => {
                      controller.clearFeedback();
                      setConfirmReactivateTarget(property);
                    }}
                  />
                </SurfaceCard>
              );
            })}
          </View>
        ) : null}

        <View style={styles.actionStack}>
          {hasPendingIncomingTransfer ? (
            <AppButton
              label="Review Pending Business Ownership Transfer"
              variant="primary"
              leadingIcon="building"
              disabled={isRefreshing || isSigningOut || isReactivating}
              fullWidth
              onPress={() =>
                router.push(APP_ROUTES.INCOMING_OWNERSHIP_TRANSFER)
              }
            />
          ) : null}

          <AppButton
            label="Open Warden Invitation"
            variant={
              hasOwnedArchived || hasPendingIncomingTransfer
                ? 'outline'
                : 'primary'
            }
            leadingIcon="staff"
            disabled={isRefreshing || isSigningOut || isReactivating}
            fullWidth
            onPress={() => router.push(APP_ROUTES.INVITE)}
          />

          {canStartOwnerOnboarding ? (
            <AppButton
              label="Set Up New PG Property (Owner)"
              variant="outline"
              leadingIcon="building"
              disabled={isRefreshing || isSigningOut || isReactivating}
              fullWidth
              onPress={() => router.push(APP_ROUTES.OWNER_ONBOARDING)}
            />
          ) : null}

          <AppButton
            label={isRefreshing ? 'Checking Access...' : 'Retry Access Check'}
            variant="outline"
            leadingIcon="refresh"
            loading={isRefreshing}
            disabled={isRefreshing || isSigningOut || isReactivating}
            fullWidth
            onPress={() => {
              void handleRetryCheck();
            }}
          />

          <AppButton
            label="Sign Out"
            variant="ghost"
            loading={isSigningOut}
            disabled={isSigningOut || isRefreshing || isReactivating}
            fullWidth
            onPress={() => {
              void handleSignOut();
            }}
          />
        </View>
      </SurfaceCard>

      <ConfirmDialog
        visible={activeConfirmTarget !== null}
        title="Reactivate Property?"
        message={
          activeConfirmTarget
            ? `${activeConfirmTarget.name} will return to active status and reopen your workspace. All historical rooms, tenants, stays, agreements, payments, and deposits remain preserved without duplication.`
            : ''
        }
        confirmLabel="Reactivate Property"
        cancelLabel="Keep Archived"
        icon="refresh"
        onConfirm={() => {
          void handleConfirmReactivate();
        }}
        onCancel={() => setConfirmReactivateTarget(null)}
      />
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
  feedbackBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.sm,
    padding: Spacing.md,
    borderRadius: Radii.md,
    borderWidth: LayoutConstants.borderWidth,
  },
  feedbackText: {
    flex: 1,
  },
  archivedErrorBox: {
    gap: Spacing.sm,
  },
  archivedSection: {
    gap: Spacing.sm,
  },
  archivedHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  archivedCard: {
    gap: Spacing.md,
  },
  archivedCardHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  archivedCardText: {
    flex: 1,
    gap: Spacing.xxs,
  },
  actionStack: {
    gap: Spacing.sm,
  },
});
