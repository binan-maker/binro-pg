import { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshControl, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';

import { ScreenContainer, ScreenHeader } from '@/components/layout';
import {
  AppButton,
  AppIcon,
  AppInput,
  AppText,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  LoadingState,
  StatusBadge,
  SurfaceCard,
} from '@/components/ui';
import { LayoutConstants, Radii, Spacing } from '@/constants/theme';
import { useAccess } from '@/features/access';
import { formatIndianPhoneDisplay, useAuth } from '@/features/auth';
import { useOnboarding } from '@/features/onboarding';
import {
  type PendingOwnershipTransfer,
  formatTransferDateTime,
  useOwnership,
  validateAcceptTransferOwnerName,
} from '@/features/ownership';
import { useResponsiveLayout } from '@/hooks/use-responsive-layout';
import { useTheme } from '@/hooks/use-theme';
import { APP_ROUTES } from '@/types/navigation';

export default function IncomingOwnershipTransferScreen() {
  const { colors } = useTheme();
  const layout = useResponsiveLayout();
  const { user, isLoading: isAuthLoading, isAuthenticated, signOut } = useAuth();
  const {
    status: accessStatus,
    isRefreshing: isAccessRefreshing,
    refreshAccess,
  } = useAccess();
  const {
    status: onboardingStatus,
    data: onboardingData,
  } = useOnboarding();
  const {
    status,
    transfers,
    existingProfileFullName,
    loadErrorMessage,
    loadErrorCategory,
    acceptStatus,
    acceptingTransferId,
    acceptedResult,
    acceptErrorMessage,
    acceptErrorCategory,
    isRefreshing,
    refreshPendingTransfers,
    acceptTransfer,
    clearAcceptError,
    clearAcceptedResult,
  } = useOwnership();

  const [nameByTransferId, setNameByTransferId] = useState<
    Record<string, string>
  >({});
  const [nameErrorByTransferId, setNameErrorByTransferId] = useState<
    Record<string, string | undefined>
  >({});
  const [confirmTarget, setConfirmTarget] =
    useState<PendingOwnershipTransfer | null>(null);
  const [isRefreshingPull, setIsRefreshingPull] = useState(false);
  const [isConfirmingAccess, setIsConfirmingAccess] = useState(false);
  const [accessNotice, setAccessNotice] = useState<string | null>(null);
  const [isSigningOut, setIsSigningOut] = useState(false);

  const busyRef = useRef(false);
  const lastUserIdRef = useRef<string | null>(null);

  useEffect(() => {
    const uid = user?.id ?? null;
    if (lastUserIdRef.current !== uid) {
      lastUserIdRef.current = uid;
      setNameByTransferId({});
      setNameErrorByTransferId({});
      setConfirmTarget(null);
      setAccessNotice(null);
      setIsConfirmingAccess(false);
    }
  }, [user?.id]);

  const knownProfileFullName =
    existingProfileFullName?.trim() ||
    onboardingData?.fullName?.trim() ||
    null;

  const isSubmittingAccept = acceptStatus === 'submitting';

  const handlePullRefresh = useCallback(async () => {
    if (isSubmittingAccept || isSigningOut) {
      return;
    }
    setIsRefreshingPull(true);
    try {
      await refreshPendingTransfers();
    } finally {
      setIsRefreshingPull(false);
    }
  }, [isSigningOut, isSubmittingAccept, refreshPendingTransfers]);

  const handlePrepareAccept = (transfer: PendingOwnershipTransfer) => {
    if (busyRef.current || isSubmittingAccept || isSigningOut) {
      return;
    }
    clearAcceptError();
    setAccessNotice(null);

    const needsNameField = !knownProfileFullName && !transfer.targetOwnerName;
    if (needsNameField) {
      const rawName = nameByTransferId[transfer.transferId] ?? '';
      const validation = validateAcceptTransferOwnerName(rawName);
      if (!validation.isValid) {
        setNameErrorByTransferId((prev) => ({
          ...prev,
          [transfer.transferId]: validation.error,
        }));
        return;
      }
    }

    setConfirmTarget(transfer);
  };

  const handleConfirmAccept = async () => {
    const target = confirmTarget;
    setConfirmTarget(null);
    if (!target || busyRef.current || isSubmittingAccept || isSigningOut) {
      return;
    }

    busyRef.current = true;
    setAccessNotice(null);

    try {
      const needsNameField = !knownProfileFullName && !target.targetOwnerName;
      const suppliedName = needsNameField
        ? nameByTransferId[target.transferId] ?? null
        : null;

      const outcome = await acceptTransfer(target.transferId, suppliedName);
      if (outcome.ok) {
        setIsConfirmingAccess(true);
        try {
          const refreshRes = await refreshAccess({
            forceFresh: true,
            preferredPropertyId: outcome.result.firstPropertyId,
          });
          if (!refreshRes.ok) {
            setAccessNotice(refreshRes.error);
          } else if (refreshRes.status !== 'owner') {
            setAccessNotice(
              'Ownership transfer completed, and workspace access is still syncing. Tap Continue to retry.'
            );
          }
        } finally {
          setIsConfirmingAccess(false);
        }
      }
    } finally {
      busyRef.current = false;
    }
  };

  const handleContinueAfterAcceptance = async () => {
    if (
      busyRef.current ||
      isConfirmingAccess ||
      isAccessRefreshing ||
      isSigningOut
    ) {
      return;
    }

    if (accessStatus === 'owner') {
      clearAcceptedResult();
      router.replace(APP_ROUTES.HOME);
      return;
    }

    busyRef.current = true;
    setIsConfirmingAccess(true);
    setAccessNotice(null);
    try {
      const refreshRes = await refreshAccess({
        forceFresh: true,
        preferredPropertyId: acceptedResult?.firstPropertyId ?? null,
      });
      if (refreshRes.ok && refreshRes.status === 'owner') {
        clearAcceptedResult();
        router.replace(APP_ROUTES.HOME);
      } else if (!refreshRes.ok) {
        setAccessNotice(refreshRes.error);
      } else {
        setAccessNotice(
          'Your new owner access is not confirmed yet. Tap Continue to check again.'
        );
      }
    } finally {
      setIsConfirmingAccess(false);
      busyRef.current = false;
    }
  };

  const handleSignOut = async () => {
    if (busyRef.current || isSubmittingAccept || isSigningOut) {
      return;
    }
    busyRef.current = true;
    setIsSigningOut(true);
    try {
      const res = await signOut();
      if (res.ok) {
        router.replace(APP_ROUTES.SIGN_IN);
      }
    } finally {
      busyRef.current = false;
      setIsSigningOut(false);
    }
  };

  const handleExitWithoutTransfer = () => {
    if (accessStatus === 'owner' || accessStatus === 'warden') {
      router.replace(APP_ROUTES.HOME);
      return;
    }
    if (onboardingStatus !== 'completed') {
      router.replace(APP_ROUTES.OWNER_ONBOARDING);
      return;
    }
    router.replace(APP_ROUTES.NO_ACCESS);
  };

  if (isAuthLoading || status === 'loading') {
    return (
      <ScreenContainer
        centered
        maxWidth={layout.authMaxWidth}
        header={
          <ScreenHeader
            title="Business Ownership Transfer"
            subtitle="Checking pending transfers"
            showBack={accessStatus === 'owner' || accessStatus === 'warden'}
            maxWidth={layout.authMaxWidth}
          />
        }>
        <LoadingState
          title="Checking ownership transfers..."
          description="Looking up live business ownership transfers for your verified Indian mobile number."
        />
      </ScreenContainer>
    );
  }

  if (!isAuthenticated || !user || status === 'unauthenticated') {
    return (
      <ScreenContainer
        centered
        maxWidth={layout.authMaxWidth}
        header={
          <ScreenHeader
            title="Business Ownership Transfer"
            subtitle="Mobile sign-in required"
            showBack
            maxWidth={layout.authMaxWidth}
          />
        }>
        <SurfaceCard style={{ ...styles.card, padding: layout.cardPadding }}>
          <View style={styles.headerBlock}>
            <StatusBadge label="Sign In Required" tone="warning" />
            <AppText variant="heading" color="textPrimary">
              Sign in to review transfers
            </AppText>
            <AppText variant="body" color="textSecondary">
              Verify your Indian mobile number with OTP to view and accept any business ownership transfer sent to your number.
            </AppText>
          </View>
          <AppButton
            label="Go to Sign In"
            fullWidth
            onPress={() => router.replace(APP_ROUTES.SIGN_IN)}
          />
        </SurfaceCard>
      </ScreenContainer>
    );
  }

  if (acceptStatus === 'accepted' && acceptedResult) {
    const propertyWord =
      acceptedResult.propertyIds.length === 1 ? 'property' : 'properties';
    const isSyncing = isConfirmingAccess || isAccessRefreshing;

    return (
      <ScreenContainer
        centered
        maxWidth={layout.authMaxWidth}
        header={
          <ScreenHeader
            title="Ownership Accepted"
            subtitle="Business transfer completed"
            maxWidth={layout.authMaxWidth}
          />
        }>
        <SurfaceCard style={{ ...styles.card, padding: layout.cardPadding }}>
          <View style={styles.headerBlock}>
            <StatusBadge label="Transfer Accepted" tone="success" />
            <AppText variant="heading" color="textPrimary">
              You now own {acceptedResult.businessName}
            </AppText>
            <AppText variant="body" color="textSecondary">
              {`Ownership of ${acceptedResult.businessName} and ${acceptedResult.propertyIds.length} linked ${propertyWord} has been transferred to your verified account.`}
            </AppText>
          </View>

          <SurfaceCard subtle style={styles.summaryCard}>
            <View style={styles.summaryRow}>
              <AppText variant="caption" color="textSecondary">
                Business Name
              </AppText>
              <AppText variant="bodyMedium" color="textPrimary">
                {acceptedResult.businessName}
              </AppText>
            </View>
            <View style={styles.summaryRow}>
              <AppText variant="caption" color="textSecondary">
                Linked Properties Transferred
              </AppText>
              <AppText variant="bodyMedium" color="textPrimary">
                {`${acceptedResult.propertyIds.length} ${propertyWord}`}
              </AppText>
            </View>
            <View style={styles.summaryRow}>
              <AppText variant="caption" color="textSecondary">
                Accepted At
              </AppText>
              <AppText variant="bodyMedium" color="textPrimary">
                {formatTransferDateTime(acceptedResult.acceptedAt)}
              </AppText>
            </View>
            {acceptedResult.revokedWardenMembershipCount > 0 ? (
              <View style={styles.summaryRow}>
                <AppText variant="caption" color="textSecondary">
                  Role Update
                </AppText>
                <AppText variant="caption" color="info">
                  Your previous warden role on transferred properties was automatically upgraded to Owner access.
                </AppText>
              </View>
            ) : null}
          </SurfaceCard>

          {accessNotice ? (
            <View
              style={[
                styles.banner,
                {
                  backgroundColor: colors.warningSurface,
                  borderColor: colors.warningBorder,
                },
              ]}>
              <AppIcon name="warning" size="sm" color={colors.warning} />
              <AppText variant="caption" color="warning" style={styles.bannerText}>
                {accessNotice}
              </AppText>
            </View>
          ) : null}

          <View style={styles.actionStack}>
            <AppButton
              label={
                isSyncing
                  ? 'Confirming Owner Access...'
                  : accessStatus === 'owner'
                    ? 'Open Owner Workspace'
                    : 'Verify Access & Continue'
              }
              leadingIcon="home"
              loading={isSyncing}
              disabled={isSyncing || isSigningOut}
              fullWidth
              onPress={() => {
                void handleContinueAfterAcceptance();
              }}
            />

            {transfers.length > 0 ? (
              <AppButton
                label={`View ${transfers.length} Remaining Transfer${transfers.length === 1 ? '' : 's'}`}
                variant="outline"
                disabled={isSyncing || isSigningOut}
                fullWidth
                onPress={clearAcceptedResult}
              />
            ) : null}
          </View>
        </SurfaceCard>
      </ScreenContainer>
    );
  }

  if (status === 'error') {
    return (
      <ScreenContainer
        centered
        maxWidth={layout.authMaxWidth}
        header={
          <ScreenHeader
            title="Business Ownership Transfer"
            subtitle="Unable to check transfers"
            showBack={accessStatus === 'owner' || accessStatus === 'warden'}
            maxWidth={layout.authMaxWidth}
          />
        }>
        <ErrorState
          title={
            loadErrorCategory === 'network'
              ? 'Connection issue'
              : 'Unable to check ownership transfers'
          }
          message={
            loadErrorMessage ??
            'Could not verify pending ownership transfers right now. Please try again.'
          }
          retryLabel={isRefreshing ? 'Checking...' : 'Retry Check'}
          onRetry={() => {
            void refreshPendingTransfers();
          }}
        />

        <View style={styles.actionStack}>
          {accessStatus === 'no_access' && onboardingStatus !== 'completed' ? (
            <AppButton
              label="Set Up New PG Property Instead"
              variant="outline"
              disabled={isSigningOut}
              fullWidth
              onPress={() => router.replace(APP_ROUTES.OWNER_ONBOARDING)}
            />
          ) : null}

          <AppButton
            label="Sign Out"
            variant="ghost"
            loading={isSigningOut}
            disabled={isSigningOut}
            fullWidth
            onPress={() => {
              void handleSignOut();
            }}
          />
        </View>
      </ScreenContainer>
    );
  }

  const verifiedPhoneDisplay = formatIndianPhoneDisplay(user.phone);
  const hasWorkspaceAccess =
    accessStatus === 'owner' || accessStatus === 'warden';

  return (
    <ScreenContainer
      maxWidth={layout.authMaxWidth}
      header={
        <ScreenHeader
          title="Incoming Transfers"
          subtitle="Business ownership offers for your number"
          showBack={hasWorkspaceAccess || onboardingStatus !== 'completed'}
          maxWidth={layout.authMaxWidth}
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
      <SurfaceCard subtle style={styles.phoneBanner}>
        <View style={styles.phoneBannerRow}>
          <AppIcon name="shield" size="sm" color={colors.primary} />
          <View style={styles.phoneBannerText}>
            <AppText variant="caption" color="textSecondary">
              Verified Mobile Number
            </AppText>
            <AppText variant="bodyMedium" color="textPrimary">
              {verifiedPhoneDisplay}
            </AppText>
          </View>
          <StatusBadge
            label={
              transfers.length > 0
                ? `${transfers.length} Pending`
                : 'Up to Date'
            }
            tone={transfers.length > 0 ? 'warning' : 'neutral'}
          />
        </View>
      </SurfaceCard>

      {acceptErrorMessage ? (
        <View
          style={[
            styles.banner,
            {
              backgroundColor: colors.errorSurface,
              borderColor: colors.errorBorder,
            },
          ]}>
          <AppIcon name="error" size="sm" color={colors.error} />
          <View style={styles.bannerBody}>
            <AppText variant="caption" color="error">
              {acceptErrorMessage}
            </AppText>
            {acceptErrorCategory === 'phone_mismatch' ? (
              <AppText variant="caption" color="textSecondary">
                Sign out and verify the invited Indian mobile number (+91) to accept this transfer.
              </AppText>
            ) : null}
          </View>
        </View>
      ) : null}

      {transfers.length === 0 ? (
        <View style={styles.card}>
          <EmptyState
            icon="building"
            title="No pending ownership transfers"
            description={`There are no active business ownership transfer requests for ${verifiedPhoneDisplay}. If someone initiates a transfer to your number, tap Check Again below.`}
            actionLabel={isRefreshing ? 'Checking...' : 'Check Again'}
            onActionPress={() => {
              void refreshPendingTransfers();
            }}
          />

          <View style={styles.actionStack}>
            <AppButton
              label={
                hasWorkspaceAccess
                  ? 'Return to Workspace'
                  : onboardingStatus !== 'completed'
                    ? 'Set Up New PG Property (Owner)'
                    : 'View Account Access'
              }
              variant="outline"
              disabled={isRefreshing || isSigningOut}
              fullWidth
              onPress={handleExitWithoutTransfer}
            />
            {!hasWorkspaceAccess ? (
              <AppButton
                label="Sign Out"
                variant="ghost"
                loading={isSigningOut}
                disabled={isRefreshing || isSigningOut}
                fullWidth
                onPress={() => {
                  void handleSignOut();
                }}
              />
            ) : null}
          </View>
        </View>
      ) : (
        <>
          {transfers.map((transfer) => {
            const isThisAccepting =
              isSubmittingAccept && acceptingTransferId === transfer.transferId;
            const propertyWord =
              transfer.propertyCount === 1 ? 'property' : 'properties';
            const showOptionalNameInput =
              !knownProfileFullName && !transfer.targetOwnerName;
            const nameValue = nameByTransferId[transfer.transferId] ?? '';
            const nameError = nameErrorByTransferId[transfer.transferId];

            return (
              <SurfaceCard
                key={transfer.transferId}
                style={{ ...styles.card, padding: layout.cardPadding }}>
                <View style={styles.transferHeader}>
                  <View style={styles.transferTitleWrap}>
                    <AppText variant="heading" color="textPrimary">
                      {transfer.businessName}
                    </AppText>
                    {transfer.legalName ? (
                      <AppText variant="caption" color="textSecondary">
                        {transfer.legalName}
                      </AppText>
                    ) : null}
                  </View>
                  <StatusBadge label="Pending Acceptance" tone="warning" />
                </View>

                <SurfaceCard subtle style={styles.summaryCard}>
                  <View style={styles.summaryRow}>
                    <AppText variant="caption" color="textSecondary">
                      Included Properties
                    </AppText>
                    <AppText variant="bodyMedium" color="textPrimary">
                      {`${transfer.propertyCount} PG ${propertyWord}`}
                    </AppText>
                  </View>
                  {transfer.propertyNames.length > 0 ? (
                    <View style={styles.propertyList}>
                      {transfer.propertyNames.map((propName, index) => (
                        <View
                          key={`${transfer.transferId}-prop-${index}`}
                          style={styles.propertyListItem}>
                          <AppIcon
                            name="building"
                            size="sm"
                            color={colors.primary}
                          />
                          <AppText
                            variant="body"
                            color="textPrimary"
                            style={styles.propertyListText}>
                            {propName}
                          </AppText>
                        </View>
                      ))}
                    </View>
                  ) : null}
                  {transfer.targetOwnerName ? (
                    <View style={styles.summaryRow}>
                      <AppText variant="caption" color="textSecondary">
                        Recipient Name on Request
                      </AppText>
                      <AppText variant="bodyMedium" color="textPrimary">
                        {transfer.targetOwnerName}
                      </AppText>
                    </View>
                  ) : null}
                  <View style={styles.summaryRow}>
                    <AppText variant="caption" color="textSecondary">
                      Offer Expires
                    </AppText>
                    <AppText variant="bodyMedium" color="textPrimary">
                      {formatTransferDateTime(transfer.expiresAt)}
                    </AppText>
                  </View>
                </SurfaceCard>

                <View
                  style={[
                    styles.banner,
                    {
                      backgroundColor: colors.infoSurface,
                      borderColor: colors.infoBorder,
                    },
                  ]}>
                  <AppIcon name="info" size="sm" color={colors.info} />
                  <AppText
                    variant="caption"
                    color="textPrimary"
                    style={styles.bannerText}>
                    Accepting transfers full business and property ownership to your account. Existing wardens stay intact; if you are currently a warden on any included property, your role upgrades to Owner.
                  </AppText>
                </View>

                {showOptionalNameInput ? (
                  <AppInput
                    label="Owner Full Name (Optional)"
                    autoCapitalize="words"
                    autoComplete="name"
                    textContentType="name"
                    editable={!isSubmittingAccept && !isSigningOut}
                    value={nameValue}
                    onChangeText={(text) => {
                      setNameByTransferId((prev) => ({
                        ...prev,
                        [transfer.transferId]: text,
                      }));
                      if (nameError) {
                        setNameErrorByTransferId((prev) => ({
                          ...prev,
                          [transfer.transferId]: undefined,
                        }));
                      }
                      if (acceptErrorMessage) {
                        clearAcceptError();
                      }
                    }}
                    placeholder="Enter your full name"
                    helperText="Saved to your owner profile when accepting."
                    errorText={nameError}
                  />
                ) : null}

                <AppButton
                  label={
                    isThisAccepting
                      ? 'Accepting Ownership...'
                      : 'Review & Accept Ownership'
                  }
                  leadingIcon="check"
                  loading={isThisAccepting}
                  disabled={
                    isSubmittingAccept ||
                    isRefreshing ||
                    isSigningOut ||
                    isConfirmingAccess
                  }
                  fullWidth
                  onPress={() => handlePrepareAccept(transfer)}
                />
              </SurfaceCard>
            );
          })}

          <SurfaceCard subtle style={styles.footerCard}>
            <View style={styles.actionStack}>
              <AppButton
                label={isRefreshing ? 'Refreshing...' : 'Refresh Pending Transfers'}
                variant="outline"
                leadingIcon="refresh"
                loading={isRefreshing}
                disabled={isSubmittingAccept || isRefreshing || isSigningOut}
                fullWidth
                onPress={() => {
                  void refreshPendingTransfers();
                }}
              />

              {hasWorkspaceAccess ? (
                <AppButton
                  label="Back to Workspace"
                  variant="ghost"
                  disabled={isSubmittingAccept || isSigningOut}
                  fullWidth
                  onPress={() => router.replace(APP_ROUTES.HOME)}
                />
              ) : onboardingStatus !== 'completed' ? (
                <AppButton
                  label="Set Up a Brand New PG Instead"
                  variant="ghost"
                  disabled={isSubmittingAccept || isSigningOut}
                  fullWidth
                  onPress={() => router.push(APP_ROUTES.OWNER_ONBOARDING)}
                />
              ) : null}

              {!hasWorkspaceAccess ? (
                <AppButton
                  label="Sign Out"
                  variant="ghost"
                  loading={isSigningOut}
                  disabled={isSubmittingAccept || isSigningOut}
                  fullWidth
                  onPress={() => {
                    void handleSignOut();
                  }}
                />
              ) : null}
            </View>
          </SurfaceCard>
        </>
      )}

      <ConfirmDialog
        visible={confirmTarget !== null}
        title="Accept Business Ownership?"
        message={
          confirmTarget
            ? `You are about to become the owner of "${confirmTarget.businessName}" and its ${confirmTarget.propertyCount} linked ${confirmTarget.propertyCount === 1 ? 'property' : 'properties'}. The previous owner will lose access immediately upon acceptance.`
            : ''
        }
        confirmLabel="Accept Ownership"
        cancelLabel="Cancel"
        icon="building"
        onConfirm={() => {
          void handleConfirmAccept();
        }}
        onCancel={() => setConfirmTarget(null)}
      />
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: Spacing.lg,
  },
  footerCard: {
    gap: Spacing.sm,
  },
  headerBlock: {
    gap: Spacing.xs,
  },
  phoneBanner: {
    paddingVertical: Spacing.md,
  },
  phoneBannerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  phoneBannerText: {
    flex: 1,
    gap: Spacing.xxs,
  },
  transferHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  transferTitleWrap: {
    flex: 1,
    gap: Spacing.xxs,
  },
  summaryCard: {
    gap: Spacing.sm,
  },
  summaryRow: {
    gap: Spacing.xxs,
  },
  propertyList: {
    gap: Spacing.xs,
    paddingTop: Spacing.xxs,
  },
  propertyListItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
  },
  propertyListText: {
    flex: 1,
  },
  banner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.sm,
    padding: Spacing.md,
    borderRadius: Radii.md,
    borderWidth: LayoutConstants.borderWidth,
  },
  bannerBody: {
    flex: 1,
    gap: Spacing.xxs,
  },
  bannerText: {
    flex: 1,
  },
  actionStack: {
    gap: Spacing.sm,
  },
});
