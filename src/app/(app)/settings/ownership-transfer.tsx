import { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshControl, StyleSheet, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';

import { ScreenContainer, ScreenHeader } from '@/components/layout';
import {
  AppButton,
  AppIcon,
  AppInput,
  AppText,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  ListRow,
  LoadingState,
  SectionHeader,
  StatusBadge,
  SurfaceCard,
} from '@/components/ui';
import { LayoutConstants, Radii, Spacing } from '@/constants/theme';
import { useAccess, usePermissions } from '@/features/access';
import { formatIndianPhoneDisplay, useAuth } from '@/features/auth';
import { useOnboarding } from '@/features/onboarding';
import {
  OWNERSHIP_TRANSFER_EXPIRY_DEFAULT_DAYS,
  type OutgoingTransferController,
  type OutgoingTransferFormErrors,
  type OutgoingTransferSnapshot,
  createOutgoingTransferController,
  formatTransferDateTime,
  getOwnershipTransferStatusMeta,
  resolveSingletonOwnershipBusinessAdapter,
  resolveSingletonOwnershipRpcClient,
  validateCancelTransferReason,
  validateOutgoingTransferInput,
} from '@/features/ownership';
import { useTheme } from '@/hooks/use-theme';
import { APP_ROUTES } from '@/types/navigation';

const EXPIRY_PRESET_DAYS = [7, 14, 30, 60, 90] as const;

const INITIAL_OUTGOING_SNAPSHOT: OutgoingTransferSnapshot = {
  loadStatus: 'idle',
  userId: null,
  businesses: [],
  selectedBusinessId: null,
  selectedBusiness: null,
  recoveryStatus: 'idle',
  recovery: null,
  loadError: null,
  recoveryError: null,
  mutationStatus: 'idle',
  mutationError: null,
  mutationErrorCategory: null,
  lastCancelled: null,
  feedback: null,
  ownershipLost: false,
};

export default function OutgoingOwnershipTransferScreen() {
  const { colors } = useTheme();
  const { user, isAuthenticated } = useAuth();
  const {
    status: accessStatus,
    activeProperty,
    isRefreshing: isAccessRefreshing,
    refreshAccess,
  } = useAccess();
  const permissions = usePermissions();
  const { refreshStatus: refreshOnboardingStatus } = useOnboarding();

  const controllerRef = useRef<OutgoingTransferController | null>(null);
  const [snapshot, setSnapshot] = useState<OutgoingTransferSnapshot>(
    INITIAL_OUTGOING_SNAPSHOT
  );

  const [targetPhoneInput, setTargetPhoneInput] = useState('');
  const [targetNameInput, setTargetNameInput] = useState('');
  const [expiryDays, setExpiryDays] = useState<number>(
    OWNERSHIP_TRANSFER_EXPIRY_DEFAULT_DAYS
  );
  const [formErrors, setFormErrors] = useState<OutgoingTransferFormErrors>({});
  const [cancelReasonInput, setCancelReasonInput] = useState('');
  const [cancelReasonError, setCancelReasonError] = useState<string | null>(
    null
  );
  const [showInitiateConfirm, setShowInitiateConfirm] = useState(false);
  const [showCancelConfirm, setShowCancelConfirm] = useState(false);
  const [isRefreshingPull, setIsRefreshingPull] = useState(false);
  const wasBlurredRef = useRef(false);

  const handleOwnershipChanged = useCallback(async () => {
    await Promise.all([
      refreshAccess({ forceFresh: true }),
      refreshOnboardingStatus(),
    ]);
  }, [refreshAccess, refreshOnboardingStatus]);

  useEffect(() => {
    const controller = createOutgoingTransferController({
      resolveRpcClient: resolveSingletonOwnershipRpcClient,
      resolveBusinessAdapter: resolveSingletonOwnershipBusinessAdapter,
      onOwnershipChanged: handleOwnershipChanged,
    });
    controllerRef.current = controller;

    const unsubscribe = controller.subscribe((next) => {
      setSnapshot(next);
    });

    return () => {
      unsubscribe();
      controller.dispose();
      if (controllerRef.current === controller) {
        controllerRef.current = null;
      }
    };
  }, [handleOwnershipChanged]);

  const isActiveOwner =
    isAuthenticated &&
    Boolean(user?.id) &&
    accessStatus === 'owner' &&
    permissions.canManageProperty &&
    activeProperty?.role === 'owner' &&
    activeProperty.status === 'active';

  const currentUserId = isActiveOwner ? (user?.id ?? null) : null;

  useEffect(() => {
    controllerRef.current?.setContext({
      userId: currentUserId,
    });
  }, [currentUserId, handleOwnershipChanged]);

  useFocusEffect(
    useCallback(() => {
      if (wasBlurredRef.current && currentUserId) {
        wasBlurredRef.current = false;
        void controllerRef.current?.refreshAll();
      }
      return () => {
        wasBlurredRef.current = true;
      };
    }, [currentUserId])
  );

  const isMutating = snapshot.mutationStatus !== 'idle';

  const handlePullRefresh = useCallback(async () => {
    if (isMutating || !currentUserId) {
      return;
    }
    setIsRefreshingPull(true);
    try {
      await Promise.all([
        controllerRef.current?.refreshAll() ?? Promise.resolve(),
        refreshAccess({ forceFresh: true }),
      ]);
    } finally {
      setIsRefreshingPull(false);
    }
  }, [currentUserId, isMutating, refreshAccess]);

  const handlePrepareInitiate = () => {
    if (isMutating || !snapshot.selectedBusinessId) {
      return;
    }
    controllerRef.current?.clearMutationError();
    controllerRef.current?.clearFeedback();

    const validation = validateOutgoingTransferInput({
      businessId: snapshot.selectedBusinessId,
      targetOwnerPhone: targetPhoneInput,
      targetOwnerName: targetNameInput,
      expiresInDays: expiryDays,
    });

    if (!validation.isValid) {
      setFormErrors(validation.errors);
      return;
    }

    setFormErrors({});
    setShowInitiateConfirm(true);
  };

  const handleConfirmInitiate = async () => {
    setShowInitiateConfirm(false);
    if (isMutating || !snapshot.selectedBusinessId) {
      return;
    }

    const controller = controllerRef.current;
    if (!controller) {
      return;
    }

    const outcome = await controller.initiateTransfer({
      businessId: snapshot.selectedBusinessId,
      targetOwnerPhone: targetPhoneInput,
      targetOwnerName: targetNameInput,
      expiresInDays: expiryDays,
    });

    if (outcome.ok) {
      setTargetPhoneInput('');
      setTargetNameInput('');
      setExpiryDays(OWNERSHIP_TRANSFER_EXPIRY_DEFAULT_DAYS);
      setFormErrors({});
    }
  };

  const handlePrepareCancel = () => {
    if (isMutating || !snapshot.recovery?.hasTransfer || !snapshot.recovery.canCancel) {
      return;
    }
    controllerRef.current?.clearMutationError();
    controllerRef.current?.clearFeedback();

    const validation = validateCancelTransferReason(cancelReasonInput);
    if (!validation.isValid) {
      setCancelReasonError(validation.error);
      return;
    }

    setCancelReasonError(null);
    setShowCancelConfirm(true);
  };

  const handleConfirmCancel = async () => {
    const transferId = snapshot.recovery?.hasTransfer
      ? snapshot.recovery.transferId
      : null;
    setShowCancelConfirm(false);
    const controller = controllerRef.current;
    if (!transferId || isMutating || !controller) {
      return;
    }

    const outcome = await controller.cancelTransfer(
      transferId,
      cancelReasonInput
    );
    if (outcome.ok) {
      setCancelReasonInput('');
      setCancelReasonError(null);
    }
  };

  if (!isActiveOwner) {
    return (
      <ScreenContainer
        header={
          <ScreenHeader
            title="Business Ownership Transfer"
            subtitle="Owner access required"
            showBack
          />
        }>
        <ErrorState
          title="Owner access required"
          message="Only an active PG business owner can view or initiate a business ownership transfer."
          retryLabel={isAccessRefreshing ? 'Checking...' : 'Refresh Access'}
          onRetry={() => {
            void refreshAccess({ forceFresh: true });
          }}
        />
        <AppButton
          label="Return to Settings"
          variant="outline"
          fullWidth
          onPress={() => router.replace(APP_ROUTES.SETTINGS)}
        />
      </ScreenContainer>
    );
  }

  if (snapshot.ownershipLost) {
    return (
      <ScreenContainer
        header={
          <ScreenHeader
            title="Ownership Transferred"
            subtitle="Access updated"
          />
        }>
        <SurfaceCard style={styles.card}>
          <View style={styles.headerBlock}>
            <StatusBadge label="Ownership Changed" tone="info" />
            <AppText variant="heading" color="textPrimary">
              You no longer own this business
            </AppText>
            <AppText variant="body" color="textSecondary">
              Ownership transfer was completed or business ownership changed. Your active workspace permissions are being refreshed from the server.
            </AppText>
          </View>
          <AppButton
            label={
              isAccessRefreshing ? 'Updating Access...' : 'Refresh Workspace Access'
            }
            loading={isAccessRefreshing}
            disabled={isAccessRefreshing}
            fullWidth
            onPress={() => {
              void refreshAccess({ forceFresh: true });
            }}
          />
        </SurfaceCard>
      </ScreenContainer>
    );
  }

  if (snapshot.loadStatus === 'loading' && snapshot.businesses.length === 0) {
    return (
      <ScreenContainer
        header={
          <ScreenHeader
            title="Business Ownership Transfer"
            subtitle="Loading owned businesses"
            showBack
          />
        }>
        <LoadingState
          title="Loading your businesses..."
          description="Fetching your owned businesses, linked PG properties, and any pending transfer requests."
        />
      </ScreenContainer>
    );
  }

  if (snapshot.loadStatus === 'error' && snapshot.businesses.length === 0) {
    return (
      <ScreenContainer
        header={
          <ScreenHeader
            title="Business Ownership Transfer"
            subtitle="Unable to load businesses"
            showBack
          />
        }>
        <ErrorState
          title="Unable to load owned businesses"
          message={
            snapshot.loadError ??
            'Could not load your businesses right now. Please try again.'
          }
          retryLabel="Retry"
          onRetry={() => {
            void controllerRef.current?.refreshAll();
          }}
        />
      </ScreenContainer>
    );
  }

  const selectedBusiness = snapshot.selectedBusiness;
  const recovery = snapshot.recovery;
  const recoveryStatusMeta = getOwnershipTransferStatusMeta(
    recovery?.hasTransfer ? recovery.status : null
  );

  const hasLivePendingTransfer = Boolean(
    recovery?.hasTransfer &&
      recovery.status === 'pending_acceptance' &&
      !recovery.isExpired
  );

  const isSelectedBusinessTransferable = Boolean(
    selectedBusiness &&
      selectedBusiness.status === 'active' &&
      selectedBusiness.properties.length > 0
  );

  const canShowInitiateForm =
    Boolean(selectedBusiness) &&
    isSelectedBusinessTransferable &&
    snapshot.recoveryStatus === 'ready' &&
    !hasLivePendingTransfer;

  const validatedPreview = selectedBusiness
    ? validateOutgoingTransferInput({
        businessId: selectedBusiness.id,
        targetOwnerPhone: targetPhoneInput,
        targetOwnerName: targetNameInput,
        expiresInDays: expiryDays,
      })
    : null;

  return (
    <ScreenContainer
      header={
        <ScreenHeader
          title="Ownership Transfer"
          subtitle="Transfer a PG business to a new owner"
          showBack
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
      {snapshot.feedback ? (
        <View
          style={[
            styles.banner,
            {
              backgroundColor:
                snapshot.feedback.tone === 'success'
                  ? colors.successSurface
                  : snapshot.feedback.tone === 'warning'
                    ? colors.warningSurface
                    : snapshot.feedback.tone === 'info'
                      ? colors.infoSurface
                      : colors.errorSurface,
              borderColor:
                snapshot.feedback.tone === 'success'
                  ? colors.successBorder
                  : snapshot.feedback.tone === 'warning'
                    ? colors.warningBorder
                    : snapshot.feedback.tone === 'info'
                      ? colors.infoBorder
                      : colors.errorBorder,
            },
          ]}>
          <AppIcon
            name={
              snapshot.feedback.tone === 'success'
                ? 'check'
                : snapshot.feedback.tone === 'warning'
                  ? 'warning'
                  : snapshot.feedback.tone === 'info'
                    ? 'info'
                    : 'error'
            }
            size="sm"
            color={
              snapshot.feedback.tone === 'success'
                ? colors.success
                : snapshot.feedback.tone === 'warning'
                  ? colors.warning
                  : snapshot.feedback.tone === 'info'
                    ? colors.info
                    : colors.error
            }
          />
          <AppText variant="caption" color="textPrimary" style={styles.bannerText}>
            {snapshot.feedback.message}
          </AppText>
        </View>
      ) : null}

      {snapshot.businesses.length === 0 ? (
        <EmptyState
          icon="building"
          title="No owned businesses found"
          description="Only verified owners of an active business with at least one linked PG property can initiate an ownership transfer."
          actionLabel="Refresh"
          onActionPress={() => {
            void controllerRef.current?.refreshAll();
          }}
        />
      ) : (
        <>
          <SectionHeader
            title={
              snapshot.businesses.length > 1
                ? 'Select Business to Transfer'
                : 'Business Selected'
            }
            subtitle={
              snapshot.businesses.length > 1
                ? 'Choose which business and linked properties you want to transfer'
                : 'Business and linked PG properties covered by transfer'
            }
          />
          <SurfaceCard padded={false}>
            {snapshot.businesses.map((biz, idx) => {
              const isSelected = biz.id === selectedBusiness?.id;
              const propCount = biz.properties.length;
              const propWord = propCount === 1 ? 'property' : 'properties';
              const propPreview = biz.properties
                .slice(0, 3)
                .map((p) => p.name)
                .join(', ');
              const subtitleText = [
                `${propCount} ${propWord}`,
                propPreview || 'No linked properties',
              ].join(' · ');

              return (
                <ListRow
                  key={biz.id}
                  title={biz.name}
                  subtitle={subtitleText}
                  leadingIcon="building"
                  leadingBadgeTone={isSelected ? 'primary' : 'neutral'}
                  showDivider={idx < snapshot.businesses.length - 1}
                  trailingAccessory={
                    <StatusBadge
                      label={
                        isSelected
                          ? 'Selected'
                          : biz.status === 'active'
                            ? 'Active'
                            : biz.status
                      }
                      tone={
                        isSelected
                          ? 'info'
                          : biz.status === 'active'
                            ? 'success'
                            : 'warning'
                      }
                    />
                  }
                  onPress={
                    snapshot.businesses.length > 1 && !isMutating
                      ? () => {
                          setFormErrors({});
                          setCancelReasonError(null);
                          void controllerRef.current?.selectBusiness(biz.id);
                        }
                      : undefined
                  }
                />
              );
            })}
          </SurfaceCard>

          {selectedBusiness ? (
            <>
              <SurfaceCard subtle style={styles.card}>
                <View style={styles.headerBlock}>
                  <AppText variant="label" color="textPrimary">
                    Properties Linked to {selectedBusiness.name}
                  </AppText>
                  <AppText variant="caption" color="textSecondary">
                    All linked properties transfer together when ownership transfer is accepted.
                  </AppText>
                </View>

                {selectedBusiness.properties.length === 0 ? (
                  <AppText variant="caption" color="warning">
                    This business does not currently have any linked properties, so ownership transfer cannot be initiated.
                  </AppText>
                ) : (
                  <View style={styles.propertyList}>
                    {selectedBusiness.properties.map((prop) => {
                      const loc = [prop.city, prop.state]
                        .filter((v): v is string => Boolean(v))
                        .join(', ');
                      return (
                        <View key={prop.propertyId} style={styles.propertyItem}>
                          <AppIcon
                            name="building"
                            size="sm"
                            color={colors.primary}
                          />
                          <View style={styles.propertyItemText}>
                            <AppText variant="bodyMedium" color="textPrimary">
                              {prop.name}
                            </AppText>
                            {loc ? (
                              <AppText variant="caption" color="textSecondary">
                                {loc}
                              </AppText>
                            ) : null}
                          </View>
                          <StatusBadge
                            label={
                              prop.status === 'active' ? 'Active' : 'Archived'
                            }
                            tone={
                              prop.status === 'active' ? 'success' : 'neutral'
                            }
                          />
                        </View>
                      );
                    })}
                  </View>
                )}

                {selectedBusiness.status !== 'active' ? (
                  <View
                    style={[
                      styles.banner,
                      {
                        backgroundColor: colors.warningSurface,
                        borderColor: colors.warningBorder,
                      },
                    ]}>
                    <AppIcon name="warning" size="sm" color={colors.warning} />
                    <AppText
                      variant="caption"
                      color="warning"
                      style={styles.bannerText}>
                      {`Only active businesses can initiate an ownership transfer (current status: ${selectedBusiness.status}).`}
                    </AppText>
                  </View>
                ) : null}
              </SurfaceCard>

              <SectionHeader
                title="Current Transfer Status"
                subtitle="Authoritative status recovered from BinRo PG"
              />

              {snapshot.recoveryStatus === 'loading' ? (
                <LoadingState
                  title="Checking transfer status..."
                  description="Recovering any active or previous ownership transfer for this business."
                />
              ) : snapshot.recoveryStatus === 'error' ? (
                <ErrorState
                  title="Unable to check transfer status"
                  message={
                    snapshot.recoveryError ??
                    'Could not load the transfer status for this business.'
                  }
                  retryLabel="Retry Check"
                  onRetry={() => {
                    void controllerRef.current?.refreshRecovery();
                  }}
                />
              ) : recovery?.hasTransfer ? (
                <SurfaceCard style={styles.card}>
                  <View style={styles.recoveryHeader}>
                    <View style={styles.recoveryTitleWrap}>
                      <AppText variant="subheading" color="textPrimary">
                        Latest Ownership Transfer
                      </AppText>
                      <AppText variant="caption" color="textSecondary">
                        {formatIndianPhoneDisplay(recovery.targetOwnerPhoneE164)}
                      </AppText>
                    </View>
                    <StatusBadge
                      label={recoveryStatusMeta.label}
                      tone={recoveryStatusMeta.tone}
                    />
                  </View>

                  <SurfaceCard subtle style={styles.summaryCard}>
                    <View style={styles.summaryRow}>
                      <AppText variant="caption" color="textSecondary">
                        Recipient Mobile Number
                      </AppText>
                      <AppText variant="bodyMedium" color="textPrimary">
                        {formatIndianPhoneDisplay(recovery.targetOwnerPhoneE164)}
                      </AppText>
                    </View>
                    {recovery.targetOwnerName ? (
                      <View style={styles.summaryRow}>
                        <AppText variant="caption" color="textSecondary">
                          Recipient Name
                        </AppText>
                        <AppText variant="bodyMedium" color="textPrimary">
                          {recovery.targetOwnerName}
                        </AppText>
                      </View>
                    ) : null}
                    <View style={styles.summaryRow}>
                      <AppText variant="caption" color="textSecondary">
                        {recovery.isExpired ? 'Expired On' : 'Expires On'}
                      </AppText>
                      <AppText variant="bodyMedium" color="textPrimary">
                        {formatTransferDateTime(recovery.expiresAt)}
                      </AppText>
                    </View>
                    {recovery.cancelledAt ? (
                      <View style={styles.summaryRow}>
                        <AppText variant="caption" color="textSecondary">
                          Cancelled At
                        </AppText>
                        <AppText variant="bodyMedium" color="textPrimary">
                          {formatTransferDateTime(recovery.cancelledAt)}
                        </AppText>
                      </View>
                    ) : null}
                    {recovery.acceptedAt ? (
                      <View style={styles.summaryRow}>
                        <AppText variant="caption" color="textSecondary">
                          Accepted At
                        </AppText>
                        <AppText variant="bodyMedium" color="textPrimary">
                          {formatTransferDateTime(recovery.acceptedAt)}
                        </AppText>
                      </View>
                    ) : null}
                    {recovery.reason ? (
                      <View style={styles.summaryRow}>
                        <AppText variant="caption" color="textSecondary">
                          Cancellation Reason
                        </AppText>
                        <AppText variant="body" color="textPrimary">
                          {recovery.reason}
                        </AppText>
                      </View>
                    ) : null}
                  </SurfaceCard>

                  {hasLivePendingTransfer ? (
                    <>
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
                          The invited owner must sign in on BinRo PG with {formatIndianPhoneDisplay(recovery.targetOwnerPhoneE164)} via SMS OTP and accept this transfer before {formatTransferDateTime(recovery.expiresAt)}.
                        </AppText>
                      </View>

                      {snapshot.mutationError ? (
                        <View
                          style={[
                            styles.banner,
                            {
                              backgroundColor: colors.errorSurface,
                              borderColor: colors.errorBorder,
                            },
                          ]}>
                          <AppIcon name="error" size="sm" color={colors.error} />
                          <AppText
                            variant="caption"
                            color="error"
                            style={styles.bannerText}>
                            {snapshot.mutationError}
                          </AppText>
                        </View>
                      ) : null}

                      {recovery.canCancel ? (
                        <View style={styles.cancelSection}>
                          <AppInput
                            label="Cancellation Reason (Optional)"
                            autoCapitalize="sentences"
                            maxLength={500}
                            editable={!isMutating}
                            value={cancelReasonInput}
                            onChangeText={(text) => {
                              setCancelReasonInput(text);
                              if (cancelReasonError) {
                                setCancelReasonError(null);
                              }
                            }}
                            placeholder="Entered wrong mobile number or postponed handover"
                            errorText={cancelReasonError ?? undefined}
                          />
                          <AppButton
                            label={
                              snapshot.mutationStatus === 'cancelling'
                                ? 'Cancelling Transfer...'
                                : 'Cancel Pending Transfer'
                            }
                            variant="danger"
                            loading={snapshot.mutationStatus === 'cancelling'}
                            disabled={isMutating}
                            fullWidth
                            onPress={handlePrepareCancel}
                          />
                        </View>
                      ) : (
                        <AppText variant="caption" color="textSecondary">
                          Only the owner who initiated this pending transfer can cancel it.
                        </AppText>
                      )}
                    </>
                  ) : null}
                </SurfaceCard>
              ) : (
                <SurfaceCard subtle style={styles.card}>
                  <AppText variant="body" color="textSecondary">
                    No active ownership transfer exists for {selectedBusiness.name}.
                  </AppText>
                </SurfaceCard>
              )}

              {canShowInitiateForm ? (
                <>
                  <SectionHeader
                    title="Initiate Ownership Transfer"
                    subtitle="Hand over ownership to a verified Indian mobile number"
                  />

                  <SurfaceCard style={styles.card}>
                    <View
                      style={[
                        styles.banner,
                        {
                          backgroundColor: colors.warningSurface,
                          borderColor: colors.warningBorder,
                        },
                      ]}>
                      <AppIcon name="warning" size="sm" color={colors.warning} />
                      <View style={styles.bannerBody}>
                        <AppText variant="label" color="textPrimary">
                          Important Ownership Consequence
                        </AppText>
                        <AppText variant="caption" color="textPrimary">
                          {`When the recipient accepts this request, ownership of ${selectedBusiness.name} and all ${selectedBusiness.properties.length} linked ${selectedBusiness.properties.length === 1 ? 'property' : 'properties'} transfers to their account, and your account loses access immediately. Existing wardens stay assigned.`}
                        </AppText>
                      </View>
                    </View>

                    {snapshot.mutationError ? (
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
                            {snapshot.mutationError}
                          </AppText>
                          {snapshot.mutationErrorCategory === 'network' ? (
                            <AppText variant="caption" color="textSecondary">
                              Your inputs are preserved. Tap Refresh Status to check if it already went through, or retry sending.
                            </AppText>
                          ) : null}
                        </View>
                      </View>
                    ) : null}

                    <AppInput
                      label="New Owner Mobile Number"
                      required
                      prefixText="+91"
                      keyboardType="phone-pad"
                      autoComplete="tel"
                      textContentType="telephoneNumber"
                      editable={!isMutating}
                      value={targetPhoneInput}
                      onChangeText={(text) => {
                        setTargetPhoneInput(text);
                        if (formErrors.targetOwnerPhone) {
                          setFormErrors((prev) => ({
                            ...prev,
                            targetOwnerPhone: undefined,
                          }));
                        }
                        if (snapshot.mutationError) {
                          controllerRef.current?.clearMutationError();
                        }
                      }}
                      placeholder="98765 43210"
                      helperText="Enter the 10-digit Indian mobile number of the incoming owner."
                      errorText={formErrors.targetOwnerPhone}
                    />

                    <AppInput
                      label="New Owner Full Name (Optional)"
                      autoCapitalize="words"
                      autoComplete="name"
                      textContentType="name"
                      maxLength={120}
                      editable={!isMutating}
                      value={targetNameInput}
                      onChangeText={(text) => {
                        setTargetNameInput(text);
                        if (formErrors.targetOwnerName) {
                          setFormErrors((prev) => ({
                            ...prev,
                            targetOwnerName: undefined,
                          }));
                        }
                      }}
                      placeholder="Suresh Reddy"
                      helperText="Helps identify the transfer request for the incoming owner."
                      errorText={formErrors.targetOwnerName}
                    />

                    <View style={styles.expiryBlock}>
                      <AppText variant="label" color="textPrimary">
                        Offer Expiry Window
                      </AppText>
                      <AppText variant="caption" color="textSecondary">
                        Defaults to 14 days (supported range: 1 to 90 days).
                      </AppText>
                      <View style={styles.expiryPresetRow}>
                        {EXPIRY_PRESET_DAYS.map((days) => {
                          const selected = expiryDays === days;
                          return (
                            <AppButton
                              key={days}
                              label={
                                days === OWNERSHIP_TRANSFER_EXPIRY_DEFAULT_DAYS
                                  ? `${days}d (Default)`
                                  : `${days}d`
                              }
                              size="sm"
                              variant={selected ? 'primary' : 'outline'}
                              disabled={isMutating}
                              onPress={() => setExpiryDays(days)}
                            />
                          );
                        })}
                      </View>
                      {formErrors.expiresInDays ? (
                        <AppText variant="caption" color="error">
                          {formErrors.expiresInDays}
                        </AppText>
                      ) : null}
                    </View>

                    <View style={styles.actionStack}>
                      <AppButton
                        label={
                          snapshot.mutationStatus === 'initiating'
                            ? 'Sending Transfer Request...'
                            : 'Review & Initiate Transfer'
                        }
                        loading={snapshot.mutationStatus === 'initiating'}
                        disabled={isMutating}
                        fullWidth
                        onPress={handlePrepareInitiate}
                      />

                      {snapshot.mutationErrorCategory === 'network' ? (
                        <AppButton
                          label="Check Server Transfer Status"
                          variant="outline"
                          leadingIcon="refresh"
                          disabled={isMutating}
                          fullWidth
                          onPress={() => {
                            void controllerRef.current?.refreshRecovery();
                          }}
                        />
                      ) : null}
                    </View>
                  </SurfaceCard>
                </>
              ) : null}
            </>
          ) : null}
        </>
      )}

      <ConfirmDialog
        visible={showInitiateConfirm && Boolean(validatedPreview?.isValid)}
        title="Initiate Ownership Transfer?"
        message={
          selectedBusiness && validatedPreview?.isValid
            ? `Send a ${validatedPreview.payload.expiresInDays}-day ownership transfer offer for "${selectedBusiness.name}" (${selectedBusiness.properties.length} ${selectedBusiness.properties.length === 1 ? 'property' : 'properties'}) to ${formatIndianPhoneDisplay(validatedPreview.payload.targetOwnerPhoneE164)}?\n\nOnce accepted, your account immediately loses owner access to this business and all linked properties.`
            : ''
        }
        confirmLabel="Initiate Transfer"
        cancelLabel="Review Again"
        destructive
        icon="warning"
        onConfirm={() => {
          void handleConfirmInitiate();
        }}
        onCancel={() => setShowInitiateConfirm(false)}
      />

      <ConfirmDialog
        visible={showCancelConfirm}
        title="Cancel Pending Ownership Transfer?"
        message={
          recovery?.hasTransfer
            ? `Cancel the pending ownership transfer for "${recovery.businessName}" to ${formatIndianPhoneDisplay(recovery.targetOwnerPhoneE164)}? The recipient will no longer be able to accept it.`
            : ''
        }
        confirmLabel="Cancel Transfer"
        cancelLabel="Keep Pending"
        destructive
        icon="warning"
        onConfirm={() => {
          void handleConfirmCancel();
        }}
        onCancel={() => setShowCancelConfirm(false)}
      />
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: Spacing.lg,
  },
  headerBlock: {
    gap: Spacing.xs,
  },
  propertyList: {
    gap: Spacing.sm,
  },
  propertyItem: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  propertyItemText: {
    flex: 1,
    minWidth: 140,
    gap: Spacing.xxs,
  },
  recoveryHeader: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  recoveryTitleWrap: {
    flex: 1,
    minWidth: 160,
    gap: Spacing.xxs,
  },
  summaryCard: {
    gap: Spacing.sm,
  },
  summaryRow: {
    gap: Spacing.xxs,
  },
  cancelSection: {
    gap: Spacing.md,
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
  expiryBlock: {
    gap: Spacing.xs,
  },
  expiryPresetRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.xs,
    paddingTop: Spacing.xxs,
  },
  actionStack: {
    gap: Spacing.sm,
  },
});
