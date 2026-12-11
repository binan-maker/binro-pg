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
import { useResponsiveLayout } from '@/hooks/use-responsive-layout';
import { useTheme } from '@/hooks/use-theme';
import { APP_ROUTES } from '@/types/navigation';

export default function NoAccessScreen() {
  const { colors } = useTheme();
  const layout = useResponsiveLayout();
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
    const isConfigError = errorCategory === 'config';
    const isAuthError = errorCategory === 'auth';
    const isNetworkError = errorCategory === 'network';

    const errorTitle = isConfigError
      ? 'Service configuration error'
      : isAuthError
        ? 'Session verification needed'
        : isNetworkError
          ? 'Connection issue'
          : 'Unable to verify property access';

    const errorMessage =
      accessErrorMessage ??
      (isNetworkError
        ? 'Could not connect to BinRo PG to check your property access. Verify your mobile data or Wi-Fi and try again.'
        : isAuthError
          ? 'Your session needs to be refreshed. Retry the check or sign in again with OTP.'
          : 'We could not verify your PG property access right now. Your protected workspace stays locked until access is confirmed.');

    return (
      <ScreenContainer
        centered
        maxWidth={layout.authMaxWidth}
        header={
          <ScreenHeader
            title="BinRo PG"
            subtitle="Access verification"
            showBrandMark
            maxWidth={layout.authMaxWidth}
          />
        }>
        <ErrorState
          title={errorTitle}
          message={errorMessage}
          retryLabel={
            isAuthError
              ? undefined
              : isRefreshing
                ? 'Checking...'
                : 'Retry Access Check'
          }
          onRetry={
            isAuthError
              ? undefined
              : () => {
                  void handleRetryCheck();
                }
          }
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

        <View style={styles.actionStack}>
          {isAuthError ? (
            <>
              <AppButton
                label="Sign Out & Sign In Again"
                loading={isSigningOut}
                disabled={isSigningOut || isRefreshing}
                fullWidth
                onPress={() => {
                  void handleSignOut();
                }}
              />
              <AppButton
                label={isRefreshing ? 'Checking...' : 'Retry Access Check'}
                variant="outline"
                loading={isRefreshing}
                disabled={isRefreshing || isSigningOut}
                fullWidth
                onPress={() => {
                  void handleRetryCheck();
                }}
              />
            </>
          ) : (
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
          )}
        </View>
      </ScreenContainer>
    );
  }

  const hasOnlyArchivedProperties =
    archivedPropertyCount > 0 && inactiveMembershipCount === 0;
  const hasInactiveMembership = inactiveMembershipCount > 0;
  const hasOwnedArchived = ownedArchivedProperties.length > 0;

  if (
    accessStatus === 'no_access' &&
    (onboardingStatus === 'network_error' || onboardingStatus === 'config_error') &&
    !hasOwnedArchived &&
    !hasInactiveMembership
  ) {
    const isNetwork = onboardingStatus === 'network_error';
    return (
      <ScreenContainer
        centered
        maxWidth={layout.authMaxWidth}
        header={
          <ScreenHeader
            title="BinRo PG"
            subtitle="Checking account setup"
            showBrandMark
            maxWidth={layout.authMaxWidth}
          />
        }>
        <ErrorState
          title={isNetwork ? 'Connection issue' : 'Unable to check owner setup'}
          message={
            isNetwork
              ? 'We could not verify whether you need owner setup right now. Check your internet connection and try again.'
              : 'We could not verify your onboarding status right now. Retry below or open your setup check.'
          }
          retryLabel={isRefreshing ? 'Checking...' : 'Retry Setup Check'}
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

        <View style={styles.actionStack}>
          {hasPendingIncomingTransfer ? (
            <AppButton
              label="Review Pending Business Transfer"
              leadingIcon="building"
              disabled={isRefreshing || isSigningOut}
              fullWidth
              onPress={() =>
                router.push(APP_ROUTES.INCOMING_OWNERSHIP_TRANSFER)
              }
            />
          ) : null}
          <AppButton
            label="Open Warden Invitation"
            variant="outline"
            leadingIcon="staff"
            disabled={isRefreshing || isSigningOut}
            fullWidth
            onPress={() => router.push(APP_ROUTES.INVITE)}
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
      </ScreenContainer>
    );
  }

  const isUnonboardedFirstTime =
    accessStatus === 'no_access' &&
    onboardingStatus === 'incomplete' &&
    !hasOwnedArchived &&
    !hasInactiveMembership;
  const canStartOwnerOnboarding =
    accessStatus === 'no_access' &&
    onboardingStatus !== 'completed' &&
    !hasOwnedArchived;

  let badgeLabel = 'No Active Property';
  let titleText = 'No active PG property assigned';
  let bodyText =
    'Your mobile number is signed in, but this account does not currently have active owner or warden access to any BinRo PG property.';

  if (isUnonboardedFirstTime) {
    badgeLabel = 'Owner Setup Available';
    titleText = 'Complete your PG setup';
    bodyText =
      'Your mobile number is verified. Set up your owner profile and first PG property to enter your workspace, or open a warden invitation link.';
  } else if (hasOwnedArchived) {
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
      maxWidth={layout.authMaxWidth}
      header={
        <ScreenHeader
          title="BinRo PG"
          subtitle="Property access required"
          showBrandMark
          maxWidth={layout.authMaxWidth}
        />
      }>
      <SurfaceCard style={{ ...styles.card, padding: layout.cardPadding }}>
        <View style={styles.iconRow}>
          <View
            style={[
              styles.iconCircle,
              {
                backgroundColor: isUnonboardedFirstTime
                  ? colors.primarySurface
                  : colors.warningSurface,
              },
            ]}>
            <AppIcon
              name={isUnonboardedFirstTime ? 'building' : 'lock'}
              size="lg"
              color={isUnonboardedFirstTime ? colors.primary : colors.warning}
            />
          </View>
        </View>

        <View style={styles.headerBlock}>
          <StatusBadge
            label={badgeLabel}
            tone={isUnonboardedFirstTime ? 'info' : 'warning'}
          />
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

          {isUnonboardedFirstTime && !hasPendingIncomingTransfer ? (
            <AppButton
              label="Complete Owner Setup"
              variant="primary"
              leadingIcon="building"
              disabled={isRefreshing || isSigningOut || isReactivating}
              fullWidth
              onPress={() => router.replace(APP_ROUTES.OWNER_ONBOARDING)}
            />
          ) : null}

          <AppButton
            label="Open Warden Invitation"
            variant={
              hasOwnedArchived ||
              hasPendingIncomingTransfer ||
              isUnonboardedFirstTime
                ? 'outline'
                : 'primary'
            }
            leadingIcon="staff"
            disabled={isRefreshing || isSigningOut || isReactivating}
            fullWidth
            onPress={() => router.push(APP_ROUTES.INVITE)}
          />

          {canStartOwnerOnboarding && !isUnonboardedFirstTime ? (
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
