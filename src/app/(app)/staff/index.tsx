import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, RefreshControl, StyleSheet, View } from 'react-native';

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
  SectionHeader,
  StatusBadge,
  SurfaceCard,
  type AppIconName,
} from '@/components/ui';
import { LayoutConstants, Radii, Spacing } from '@/constants/theme';
import { PropertySwitcherCard, useAccess, usePermissions } from '@/features/access';
import { formatIndianPhoneDisplay, useAuth } from '@/features/auth';
import {
  INVITATION_EXPIRY_DEFAULT_HOURS,
  INVITATION_EXPIRY_PRESETS,
  WARDEN_ROSTER_DEFAULT_LIMIT,
  type OwnerInvitationsSnapshot,
  type OwnerStaffSnapshot,
  type ShareableInvitationSummary,
  type WardenInvitationDisplayStatus,
  type WardenInvitationRecord,
  type WardenLifecycleAction,
  type WardenRosterMember,
  createOwnerInvitationsController,
  createOwnerStaffController,
  formatInvitationDateTime,
  getAllowedWardenLifecycleActions,
  resolveSingletonInvitationClient,
  resolveSingletonStaffRosterClient,
  resolveWardenDisplayName,
  shareWardenInvitationMessage,
  validateCreateInvitationInput,
} from '@/features/invitations';
import { useResponsiveLayout } from '@/hooks/use-responsive-layout';
import { useTheme } from '@/hooks/use-theme';
import type { PropertyMemberStatus } from '@/lib/supabase';
import type { SemanticTone } from '@/types/common';

const INVITATION_STATUS_BADGE_MAP: Record<
  WardenInvitationDisplayStatus,
  { label: string; tone: SemanticTone }
> = {
  pending: { label: 'Pending', tone: 'info' },
  accepted: { label: 'Accepted', tone: 'success' },
  revoked: { label: 'Revoked', tone: 'error' },
  expired: { label: 'Expired', tone: 'neutral' },
};

const ROSTER_STATUS_BADGE_MAP: Record<
  PropertyMemberStatus,
  { label: string; tone: SemanticTone }
> = {
  active: { label: 'Active', tone: 'success' },
  suspended: { label: 'Suspended', tone: 'warning' },
  invited: { label: 'Invited', tone: 'info' },
  revoked: { label: 'Revoked', tone: 'error' },
};

interface PendingLifecycleConfirmation {
  member: WardenRosterMember;
  action: WardenLifecycleAction;
}

function buildLifecycleDialogCopy(
  target: PendingLifecycleConfirmation,
  propertyName: string
): {
  title: string;
  message: string;
  confirmLabel: string;
  cancelLabel: string;
  destructive: boolean;
  icon: AppIconName;
} {
  const displayName = resolveWardenDisplayName(target.member.fullName);
  const contactText = target.member.phoneE164
    ? ` (${formatIndianPhoneDisplay(target.member.phoneE164)})`
    : '';
  const identity = `${displayName}${contactText}`;

  if (target.action === 'suspend') {
    return {
      title: 'Suspend Warden Access?',
      message: `${identity} will immediately lose access to ${propertyName}. You can reactivate their access later. Any access they hold on other properties will not be affected.`,
      confirmLabel: 'Suspend Warden',
      cancelLabel: 'Keep Active',
      destructive: true,
      icon: 'warning',
    };
  }

  if (target.action === 'reactivate') {
    return {
      title: 'Reactivate Warden Access?',
      message: `${identity} will immediately regain warden access to ${propertyName}.`,
      confirmLabel: 'Reactivate Warden',
      cancelLabel: 'Keep Suspended',
      destructive: false,
      icon: 'shield',
    };
  }

  return {
    title: 'Revoke Warden Access Permanently?',
    message: `This will permanently revoke access for ${identity} on ${propertyName}. Revoked access cannot be reactivated, and re-inviting this account is blocked while a historical membership exists. Other properties are unaffected.`,
    confirmLabel: 'Revoke Permanently',
    cancelLabel: 'Cancel',
    destructive: true,
    icon: 'warning',
  };
}

export default function StaffScreen() {
  const { colors } = useTheme();
  const layout = useResponsiveLayout();
  const {
    user,
    isLoading: isAuthLoading,
    isAuthenticated,
  } = useAuth();
  const {
    status: accessStatus,
    activeProperty,
    hasMultipleProperties,
  } = useAccess();
  const permissions = usePermissions();

  const [controller] = useState(() =>
    createOwnerInvitationsController({
      resolveClient: resolveSingletonInvitationClient,
    })
  );
  const [snapshot, setSnapshot] = useState<OwnerInvitationsSnapshot>(() =>
    controller.getSnapshot()
  );

  const [staffController] = useState(() =>
    createOwnerStaffController({
      resolveClient: resolveSingletonStaffRosterClient,
    })
  );
  const [staffSnapshot, setStaffSnapshot] = useState<OwnerStaffSnapshot>(() =>
    staffController.getSnapshot()
  );

  const [phoneInput, setPhoneInput] = useState('');
  const [selectedPresetHours, setSelectedPresetHours] = useState<number | 'custom'>(
    INVITATION_EXPIRY_DEFAULT_HOURS
  );
  const [customHoursInput, setCustomHoursInput] = useState('48');
  const [phoneError, setPhoneError] = useState<string | null>(null);
  const [expiryError, setExpiryError] = useState<string | null>(null);
  const [shareFeedback, setShareFeedback] = useState<string | null>(null);
  const [isRefreshingPull, setIsRefreshingPull] = useState(false);
  const [confirmRevokeTarget, setConfirmRevokeTarget] =
    useState<WardenInvitationRecord | null>(null);
  const [confirmLifecycleTarget, setConfirmLifecycleTarget] =
    useState<PendingLifecycleConfirmation | null>(null);

  const actionBusyRef = useRef(false);
  const staffActionBusyRef = useRef(false);
  const wasBlurredRef = useRef(false);

  useEffect(() => {
    const unsubscribe = controller.subscribe((next) => {
      setSnapshot(next);
    });
    return () => {
      unsubscribe();
      controller.dispose();
    };
  }, [controller]);

  useEffect(() => {
    const unsubscribe = staffController.subscribe((next) => {
      setStaffSnapshot(next);
    });
    return () => {
      unsubscribe();
      staffController.dispose();
    };
  }, [staffController]);

  const canManageStaffForActiveProperty =
    !isAuthLoading &&
    isAuthenticated &&
    Boolean(user?.id) &&
    accessStatus === 'owner' &&
    permissions.canManageStaff &&
    permissions.canManageInvitations &&
    activeProperty?.role === 'owner' &&
    activeProperty.status === 'active';

  const ownerUserId = canManageStaffForActiveProperty ? (user?.id ?? null) : null;
  const ownerPropertyId = canManageStaffForActiveProperty
    ? activeProperty.id
    : null;
  const ownerPropertyName = canManageStaffForActiveProperty
    ? activeProperty.name
    : null;

  useEffect(() => {
    if (ownerPropertyId && ownerUserId) {
      controller.setProperty(ownerPropertyId, ownerPropertyName);
      staffController.setContext(ownerPropertyId, ownerUserId);
    } else {
      controller.setProperty(null, null);
      staffController.setContext(null, null);
    }
  }, [
    controller,
    staffController,
    ownerPropertyId,
    ownerPropertyName,
    ownerUserId,
  ]);

  useFocusEffect(
    useCallback(() => {
      if (wasBlurredRef.current && ownerPropertyId && ownerUserId) {
        wasBlurredRef.current = false;
        void Promise.all([
          staffController.refreshRoster(),
          controller.refreshInvitations(),
        ]);
      }
      return () => {
        wasBlurredRef.current = true;
      };
    }, [controller, staffController, ownerPropertyId, ownerUserId])
  );

  const activeConfirmRevokeTarget =
    ownerPropertyId && confirmRevokeTarget?.propertyId === ownerPropertyId
      ? confirmRevokeTarget
      : null;
  const activeConfirmLifecycleTarget =
    ownerPropertyId &&
    confirmLifecycleTarget?.member.propertyId === ownerPropertyId
      ? confirmLifecycleTarget
      : null;

  const effectiveHoursValue: number | string =
    selectedPresetHours === 'custom' ? customHoursInput : selectedPresetHours;

  const isAnyStaffMutationBusy = staffSnapshot.mutatingMembershipId !== null;

  const handleCreateInvitation = async () => {
    if (actionBusyRef.current || snapshot.isCreating || snapshot.revokingInvitationId) {
      return;
    }

    const ownerPhone = user?.phone ?? null;
    const validation = validateCreateInvitationInput(
      phoneInput,
      effectiveHoursValue,
      ownerPhone
    );

    if (!validation.isValid) {
      setPhoneError(validation.phoneError ?? null);
      setExpiryError(validation.expiryError ?? null);
      return;
    }

    actionBusyRef.current = true;
    setPhoneError(null);
    setExpiryError(null);
    setShareFeedback(null);
    controller.clearActionError();

    try {
      const outcome = await controller.createInvitation({
        invitedPhone: validation.invitedPhoneE164,
        expiresInHours: validation.expiresInHours,
        ownerPhoneE164: ownerPhone,
      });

      if (outcome.ok) {
        setPhoneInput('');
        setPhoneError(null);
        setExpiryError(null);
      }
    } finally {
      actionBusyRef.current = false;
    }
  };

  const handleShareSummary = async (shareable: ShareableInvitationSummary) => {
    setShareFeedback(null);
    const outcome = await shareWardenInvitationMessage(shareable);
    if (outcome.status === 'dismissed') {
      setShareFeedback(
        'Share sheet closed. Tap Share Invitation anytime while this card is open.'
      );
    } else if (outcome.status === 'unavailable') {
      setShareFeedback(outcome.error);
    }
  };

  const handleRefreshAll = async (fromPull = false) => {
    if (fromPull) {
      setIsRefreshingPull(true);
    }
    try {
      await Promise.all([
        staffController.refreshRoster(),
        controller.refreshInvitations(),
      ]);
    } finally {
      if (fromPull) {
        setIsRefreshingPull(false);
      }
    }
  };

  const handleRefreshRosterOnly = async () => {
    await staffController.refreshRoster();
  };

  const handleRefreshInvitationsOnly = async () => {
    await controller.refreshInvitations();
  };

  const handleConfirmRevokeInvitation = async () => {
    const target = activeConfirmRevokeTarget;
    if (!target || actionBusyRef.current || snapshot.revokingInvitationId) {
      return;
    }

    setConfirmRevokeTarget(null);
    actionBusyRef.current = true;
    controller.clearActionError();
    try {
      await controller.revokeInvitation(target.id);
    } finally {
      actionBusyRef.current = false;
    }
  };

  const handleConfirmLifecycleAction = async () => {
    const target = activeConfirmLifecycleTarget;
    if (
      !target ||
      staffActionBusyRef.current ||
      staffSnapshot.mutatingMembershipId !== null
    ) {
      return;
    }

    setConfirmLifecycleTarget(null);
    staffActionBusyRef.current = true;
    staffController.clearFeedback();
    try {
      if (target.action === 'suspend') {
        await staffController.suspendWarden(target.member.membershipId);
      } else if (target.action === 'reactivate') {
        await staffController.reactivateWarden(target.member.membershipId);
      } else {
        await staffController.revokeWarden(target.member.membershipId);
      }
    } finally {
      staffActionBusyRef.current = false;
    }
  };

  if (!canManageStaffForActiveProperty || !activeProperty) {
    return (
      <ScreenContainer
        header={
          <ScreenHeader
            title="Staff & Wardens"
            subtitle="Verifying access"
            showBack
          />
        }>
        <LoadingState
          title="Verifying owner access..."
          description="Checking your active property ownership permissions."
        />
      </ScreenContainer>
    );
  }

  const activeErrorBanner =
    !phoneError && !expiryError ? snapshot.actionError : null;

  const lifecycleDialogCopy = activeConfirmLifecycleTarget
    ? buildLifecycleDialogCopy(activeConfirmLifecycleTarget, activeProperty.name)
    : null;

  const feedbackStyle = staffSnapshot.feedback
    ? staffSnapshot.feedback.tone === 'success'
      ? {
          backgroundColor: colors.successSurface,
          borderColor: colors.successBorder,
          iconColor: colors.success,
          iconName: 'check' as const,
          textColor: 'success' as const,
        }
      : staffSnapshot.feedback.tone === 'warning'
        ? {
            backgroundColor: colors.warningSurface,
            borderColor: colors.warningBorder,
            iconColor: colors.warning,
            iconName: 'warning' as const,
            textColor: 'warning' as const,
          }
        : staffSnapshot.feedback.tone === 'info'
          ? {
              backgroundColor: colors.infoSurface,
              borderColor: colors.infoBorder,
              iconColor: colors.info,
              iconName: 'info' as const,
              textColor: 'info' as const,
            }
          : {
              backgroundColor: colors.errorSurface,
              borderColor: colors.errorBorder,
              iconColor: colors.error,
              iconName: 'error' as const,
              textColor: 'error' as const,
            }
    : null;

  return (
    <ScreenContainer
      refreshControl={
        <RefreshControl
          refreshing={isRefreshingPull}
          onRefresh={() => {
            void handleRefreshAll(true);
          }}
          tintColor={colors.primary}
          colors={[colors.primary]}
        />
      }
      header={
        <ScreenHeader
          title="Staff & Wardens"
          subtitle={activeProperty.name}
          showBack
          rightAction={<StatusBadge label="Owner" tone="success" />}
        />
      }>
      {hasMultipleProperties ? <PropertySwitcherCard compact /> : null}

      {snapshot.recentShareable ? (
        <SurfaceCard
          style={{
            ...styles.card,
            backgroundColor: colors.successSurface,
            borderColor: colors.successBorder,
          }}>
          <View style={styles.shareBannerTop}>
            <StatusBadge label="Invitation Ready" tone="success" />
            <AppText variant="caption" color="textSecondary">
              Expires {formatInvitationDateTime(snapshot.recentShareable.expiresAt)}
            </AppText>
          </View>

          <View style={styles.blockHeader}>
            <AppText variant="heading" color="textPrimary">
              Share invitation with warden
            </AppText>
            <AppText variant="body" color="textSecondary">
              Invited mobile:{' '}
              <AppText variant="bodyMedium" color="textPrimary">
                {formatIndianPhoneDisplay(snapshot.recentShareable.invitedPhoneE164)}
              </AppText>
              . Send the invite link now—for security, the link is only held briefly after creation.
            </AppText>
          </View>

          {shareFeedback ? (
            <AppText variant="caption" color="textSecondary">
              {shareFeedback}
            </AppText>
          ) : null}

          <View style={styles.shareActions}>
            <AppButton
              label="Share Invitation"
              leadingIcon="share"
              fullWidth
              onPress={() => {
                if (snapshot.recentShareable) {
                  void handleShareSummary(snapshot.recentShareable);
                }
              }}
            />
            <AppButton
              label="Done"
              variant="outline"
              fullWidth
              onPress={() => {
                setShareFeedback(null);
                controller.dismissRecentShareable();
              }}
            />
          </View>
        </SurfaceCard>
      ) : null}

      <SectionHeader
        title="Warden Roster"
        subtitle="Manage staff access for this property"
        actionLabel={staffSnapshot.loadStatus === 'loading' ? 'Refreshing...' : 'Refresh'}
        onActionPress={() => {
          if (staffSnapshot.loadStatus !== 'loading') {
            void handleRefreshRosterOnly();
          }
        }}
      />

      {staffSnapshot.counts.total > 0 ? (
        <View style={styles.summaryRow}>
          <StatusBadge
            label={`${staffSnapshot.counts.active} Active`}
            tone="success"
          />
          {staffSnapshot.counts.suspended > 0 ? (
            <StatusBadge
              label={`${staffSnapshot.counts.suspended} Suspended`}
              tone="warning"
            />
          ) : null}
          {staffSnapshot.counts.invited > 0 ? (
            <StatusBadge
              label={`${staffSnapshot.counts.invited} Invited`}
              tone="info"
            />
          ) : null}
          {staffSnapshot.counts.revoked > 0 ? (
            <StatusBadge
              label={`${staffSnapshot.counts.revoked} Revoked`}
              tone="error"
            />
          ) : null}
        </View>
      ) : null}

      {staffSnapshot.feedback && feedbackStyle ? (
        <View
          style={[
            styles.feedbackBanner,
            {
              backgroundColor: feedbackStyle.backgroundColor,
              borderColor: feedbackStyle.borderColor,
            },
          ]}>
          <View style={styles.feedbackTopRow}>
            <AppIcon
              name={feedbackStyle.iconName}
              size="sm"
              color={feedbackStyle.iconColor}
            />
            <AppText
              variant="caption"
              color={feedbackStyle.textColor}
              style={styles.bannerText}>
              {staffSnapshot.feedback.message}
            </AppText>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Dismiss message"
              hitSlop={8}
              onPress={() => staffController.clearFeedback()}>
              <AppIcon
                name="close"
                size="sm"
                color={feedbackStyle.iconColor}
              />
            </Pressable>
          </View>
          {staffSnapshot.feedback.isAmbiguous ? (
            <AppButton
              label="Refresh Roster to Verify"
              variant="outline"
              size="sm"
              leadingIcon="refresh"
              disabled={staffSnapshot.loadStatus === 'loading'}
              onPress={() => {
                void handleRefreshRosterOnly();
              }}
            />
          ) : null}
        </View>
      ) : null}

      {staffSnapshot.loadStatus === 'loading' &&
      staffSnapshot.members.length === 0 ? (
        <LoadingState
          title="Loading warden roster..."
          description="Fetching assigned wardens for your PG property."
        />
      ) : staffSnapshot.loadStatus === 'error' &&
        staffSnapshot.members.length === 0 ? (
        <ErrorState
          title="Could not load warden roster"
          message={
            staffSnapshot.loadError ??
            'Unable to load wardens for this property right now. Please try again.'
          }
          retryLabel="Retry"
          onRetry={() => {
            void handleRefreshRosterOnly();
          }}
        />
      ) : staffSnapshot.members.length === 0 ? (
        <EmptyState
          icon="staff"
          title="No wardens assigned yet"
          description="Send a warden invitation below. Once accepted, the warden will appear here so you can manage their access."
        />
      ) : (
        <View style={styles.listStack}>
          {staffSnapshot.loadError ? (
            <View
              style={[
                styles.errorBanner,
                {
                  backgroundColor: colors.errorSurface,
                  borderColor: colors.errorBorder,
                },
              ]}>
              <AppIcon name="error" size="sm" color={colors.error} />
              <AppText variant="caption" color="error" style={styles.bannerText}>
                {staffSnapshot.loadError}
              </AppText>
            </View>
          ) : null}

          {staffSnapshot.members.map((member) => {
            const badge = ROSTER_STATUS_BADGE_MAP[member.status];
            const displayName = resolveWardenDisplayName(member.fullName);
            const phoneDisplay = member.phoneE164
              ? formatIndianPhoneDisplay(member.phoneE164)
              : 'Phone unavailable';
            const allowedActions = getAllowedWardenLifecycleActions(member.status);
            const isMutatingThis =
              staffSnapshot.mutatingMembershipId === member.membershipId;

            return (
              <SurfaceCard key={member.membershipId} style={styles.inviteCard}>
                <View style={styles.inviteTopRow}>
                  <View style={styles.invitePhoneBlock}>
                    <AppText variant="subheading" color="textPrimary">
                      {displayName}
                    </AppText>
                    <AppText variant="body" color="textSecondary">
                      {phoneDisplay}
                    </AppText>
                  </View>
                  <StatusBadge label={badge.label} tone={badge.tone} />
                </View>

                <View
                  style={[
                    styles.metaBlock,
                    { borderTopColor: colors.divider },
                  ]}>
                  <View style={styles.metaRow}>
                    <AppIcon name="person" size="sm" color={colors.textSecondary} />
                    <AppText variant="caption" color="textSecondary">
                      Role: Warden
                    </AppText>
                  </View>

                  <View style={styles.metaRow}>
                    <AppIcon name="schedule" size="sm" color={colors.textSecondary} />
                    <AppText variant="caption" color="textSecondary">
                      Joined {formatInvitationDateTime(member.joinedAt)}
                    </AppText>
                  </View>

                  {member.invitationAcceptedAt ? (
                    <View style={styles.metaRow}>
                      <AppIcon name="check" size="sm" color={colors.textSecondary} />
                      <AppText variant="caption" color="textSecondary">
                        Invite accepted{' '}
                        {formatInvitationDateTime(member.invitationAcceptedAt)}
                      </AppText>
                    </View>
                  ) : null}

                  {member.status !== 'active' ? (
                    <View style={styles.metaRow}>
                      <AppIcon
                        name={member.status === 'revoked' ? 'lock' : 'info'}
                        size="sm"
                        color={
                          member.status === 'revoked'
                            ? colors.error
                            : colors.textSecondary
                        }
                      />
                      <AppText
                        variant="caption"
                        color={
                          member.status === 'revoked' ? 'error' : 'textSecondary'
                        }>
                        Updated {formatInvitationDateTime(member.updatedAt)}
                      </AppText>
                    </View>
                  ) : null}
                </View>

                {allowedActions.length > 0 ? (
                  <View
                    style={[
                      styles.rowActions,
                      layout.isSmallPhone && styles.rowActionsStacked,
                    ]}>
                    {allowedActions.includes('suspend') ? (
                      <AppButton
                        label="Suspend"
                        variant="outline"
                        size="sm"
                        fullWidth={layout.isSmallPhone}
                        loading={
                          isMutatingThis &&
                          staffSnapshot.mutatingAction === 'suspend'
                        }
                        disabled={isAnyStaffMutationBusy}
                        onPress={() =>
                          setConfirmLifecycleTarget({
                            member,
                            action: 'suspend',
                          })
                        }
                        style={!layout.isSmallPhone ? styles.rowActionButton : undefined}
                      />
                    ) : null}

                    {allowedActions.includes('reactivate') ? (
                      <AppButton
                        label="Reactivate"
                        variant="primary"
                        size="sm"
                        fullWidth={layout.isSmallPhone}
                        loading={
                          isMutatingThis &&
                          staffSnapshot.mutatingAction === 'reactivate'
                        }
                        disabled={isAnyStaffMutationBusy}
                        onPress={() =>
                          setConfirmLifecycleTarget({
                            member,
                            action: 'reactivate',
                          })
                        }
                        style={!layout.isSmallPhone ? styles.rowActionButton : undefined}
                      />
                    ) : null}

                    {allowedActions.includes('revoke') ? (
                      <AppButton
                        label="Revoke Access"
                        variant="danger"
                        size="sm"
                        fullWidth={layout.isSmallPhone}
                        loading={
                          isMutatingThis &&
                          staffSnapshot.mutatingAction === 'revoke'
                        }
                        disabled={isAnyStaffMutationBusy}
                        onPress={() =>
                          setConfirmLifecycleTarget({
                            member,
                            action: 'revoke',
                          })
                        }
                        style={!layout.isSmallPhone ? styles.rowActionButton : undefined}
                      />
                    ) : null}
                  </View>
                ) : (
                  <AppText variant="caption" color="textMuted">
                    Access permanently revoked. Re-inviting this account is blocked because a historical membership record exists.
                  </AppText>
                )}
              </SurfaceCard>
            );
          })}

          {staffSnapshot.hasMore ? (
            <AppText variant="caption" color="textSecondary">
              Showing up to {WARDEN_ROSTER_DEFAULT_LIMIT} warden records for this property.
            </AppText>
          ) : null}
        </View>
      )}

      <SurfaceCard style={styles.card}>
        <View style={styles.blockHeader}>
          <AppText variant="heading" color="textPrimary">
            Invite a Warden
          </AppText>
          <AppText variant="body" color="textSecondary">
            Enter your warden’s 10-digit Indian mobile number. They will verify that exact number via SMS OTP to join{' '}
            <AppText variant="bodyMedium" color="textPrimary">
              {activeProperty.name}
            </AppText>
            .
          </AppText>
        </View>

        {activeErrorBanner ? (
          <View
            style={[
              styles.errorBanner,
              {
                backgroundColor: colors.errorSurface,
                borderColor: colors.errorBorder,
              },
            ]}>
            <AppIcon name="error" size="sm" color={colors.error} />
            <AppText variant="caption" color="error" style={styles.bannerText}>
              {activeErrorBanner}
            </AppText>
          </View>
        ) : null}

        <AppInput
          label="Warden Mobile Number"
          required
          prefixText="+91"
          keyboardType="phone-pad"
          autoComplete="tel"
          textContentType="telephoneNumber"
          returnKeyType="done"
          editable={!snapshot.isCreating}
          value={phoneInput}
          onChangeText={(text) => {
            setPhoneInput(text);
            if (phoneError) setPhoneError(null);
            if (snapshot.actionError) controller.clearActionError();
          }}
          placeholder="98765 43210"
          errorText={phoneError ?? undefined}
          helperText="Must be a valid 10-digit Indian mobile number (+91)."
        />

        <View style={styles.expiryBlock}>
          <AppText variant="label" color="textPrimary">
            Invitation Expiry *
          </AppText>
          <View style={styles.presetGrid}>
            {INVITATION_EXPIRY_PRESETS.map((preset) => {
              const selected = selectedPresetHours === preset.hours;
              return (
                <Pressable
                  key={preset.hours}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  disabled={snapshot.isCreating}
                  onPress={() => {
                    setSelectedPresetHours(preset.hours);
                    setExpiryError(null);
                    if (snapshot.actionError) controller.clearActionError();
                  }}
                  style={[
                    styles.presetChip,
                    {
                      backgroundColor: selected
                        ? colors.primarySurface
                        : colors.surfaceSubtle,
                      borderColor: selected ? colors.primary : colors.border,
                    },
                  ]}>
                  <AppText
                    variant="label"
                    color={selected ? 'primary' : 'textPrimary'}>
                    {preset.label}
                  </AppText>
                </Pressable>
              );
            })}

            <Pressable
              accessibilityRole="button"
              accessibilityState={{ selected: selectedPresetHours === 'custom' }}
              disabled={snapshot.isCreating}
              onPress={() => {
                setSelectedPresetHours('custom');
                setExpiryError(null);
                if (snapshot.actionError) controller.clearActionError();
              }}
              style={[
                styles.presetChip,
                {
                  backgroundColor:
                    selectedPresetHours === 'custom'
                      ? colors.primarySurface
                      : colors.surfaceSubtle,
                  borderColor:
                    selectedPresetHours === 'custom'
                      ? colors.primary
                      : colors.border,
                },
              ]}>
              <AppText
                variant="label"
                color={selectedPresetHours === 'custom' ? 'primary' : 'textPrimary'}>
                Custom
              </AppText>
            </Pressable>
          </View>

          {selectedPresetHours === 'custom' ? (
            <AppInput
              label="Expiry in Hours"
              required
              keyboardType="number-pad"
              maxLength={3}
              editable={!snapshot.isCreating}
              value={customHoursInput}
              onChangeText={(text) => {
                setCustomHoursInput(text.replace(/[^0-9]/g, ''));
                if (expiryError) setExpiryError(null);
                if (snapshot.actionError) controller.clearActionError();
              }}
              placeholder="168"
              errorText={expiryError ?? undefined}
              helperText="Enter whole hours between 1 and 720 (30 days maximum)."
            />
          ) : (
            <AppText variant="caption" color="textSecondary">
              Invitations automatically expire after the selected window (maximum 30 days / 720 hours).
            </AppText>
          )}
        </View>

        <AppButton
          label="Generate Warden Invitation"
          leadingIcon="add"
          loading={snapshot.isCreating}
          disabled={snapshot.isCreating || Boolean(snapshot.revokingInvitationId)}
          fullWidth
          onPress={handleCreateInvitation}
        />
      </SurfaceCard>

      <SectionHeader
        title="Invitation History"
        subtitle="Latest warden invitations for this property"
        actionLabel={snapshot.loadStatus === 'loading' ? 'Refreshing...' : 'Refresh'}
        onActionPress={() => {
          if (snapshot.loadStatus !== 'loading') {
            void handleRefreshInvitationsOnly();
          }
        }}
      />

      {snapshot.loadStatus === 'loading' && snapshot.invitations.length === 0 ? (
        <LoadingState
          title="Loading invitations..."
          description="Fetching warden invitations for your PG property."
        />
      ) : snapshot.loadStatus === 'error' && snapshot.invitations.length === 0 ? (
        <ErrorState
          title="Could not load invitations"
          message={
            snapshot.loadError ??
            'Unable to fetch warden invitations right now. Please try again.'
          }
          retryLabel="Retry"
          onRetry={() => {
            void handleRefreshInvitationsOnly();
          }}
        />
      ) : snapshot.invitations.length === 0 ? (
        <EmptyState
          icon="staff"
          title="No warden invitations yet"
          description="Create an invitation above with your warden’s Indian mobile number to grant them access to this property."
        />
      ) : (
        <View style={styles.listStack}>
          {snapshot.loadError ? (
            <View
              style={[
                styles.errorBanner,
                {
                  backgroundColor: colors.errorSurface,
                  borderColor: colors.errorBorder,
                },
              ]}>
              <AppIcon name="error" size="sm" color={colors.error} />
              <AppText variant="caption" color="error" style={styles.bannerText}>
                {snapshot.loadError}
              </AppText>
            </View>
          ) : null}

          {snapshot.invitations.map((invitation) => {
            const badge = INVITATION_STATUS_BADGE_MAP[invitation.status];
            const isRevokingThis =
              snapshot.revokingInvitationId === invitation.id;
            const sessionShareable =
              invitation.status === 'pending'
                ? controller.getSessionShareable(invitation.id)
                : null;

            return (
              <SurfaceCard key={invitation.id} style={styles.inviteCard}>
                <View style={styles.inviteTopRow}>
                  <View style={styles.invitePhoneBlock}>
                    <AppText variant="subheading" color="textPrimary">
                      {formatIndianPhoneDisplay(invitation.invitedPhoneE164)}
                    </AppText>
                    <AppText variant="caption" color="textSecondary">
                      Created {formatInvitationDateTime(invitation.createdAt)}
                    </AppText>
                  </View>
                  <StatusBadge label={badge.label} tone={badge.tone} />
                </View>

                <View
                  style={[
                    styles.metaBlock,
                    { borderTopColor: colors.divider },
                  ]}>
                  <View style={styles.metaRow}>
                    <AppIcon name="schedule" size="sm" color={colors.textSecondary} />
                    <AppText variant="caption" color="textSecondary">
                      {invitation.status === 'expired' ? 'Expired on ' : 'Expires '}
                      {formatInvitationDateTime(invitation.expiresAt)}
                    </AppText>
                  </View>

                  {invitation.status === 'accepted' && invitation.acceptedAt ? (
                    <View style={styles.metaRow}>
                      <AppIcon name="check" size="sm" color={colors.success} />
                      <AppText variant="caption" color="success">
                        Accepted {formatInvitationDateTime(invitation.acceptedAt)}
                      </AppText>
                    </View>
                  ) : null}

                  {invitation.status === 'revoked' && invitation.revokedAt ? (
                    <View style={styles.metaRow}>
                      <AppIcon name="close" size="sm" color={colors.error} />
                      <AppText variant="caption" color="error">
                        Revoked {formatInvitationDateTime(invitation.revokedAt)}
                      </AppText>
                    </View>
                  ) : null}
                </View>

                {invitation.status === 'pending' ? (
                  <View style={styles.rowActions}>
                    {sessionShareable ? (
                      <AppButton
                        label="Share"
                        variant="outline"
                        size="sm"
                        leadingIcon="share"
                        disabled={isRevokingThis}
                        onPress={() => {
                          void handleShareSummary(sessionShareable);
                        }}
                        style={styles.rowActionButton}
                      />
                    ) : null}

                    <AppButton
                      label="Revoke"
                      variant="danger"
                      size="sm"
                      loading={isRevokingThis}
                      disabled={
                        snapshot.isCreating || Boolean(snapshot.revokingInvitationId)
                      }
                      onPress={() => setConfirmRevokeTarget(invitation)}
                      style={styles.rowActionButton}
                    />
                  </View>
                ) : null}
              </SurfaceCard>
            );
          })}
        </View>
      )}

      <ConfirmDialog
        visible={activeConfirmLifecycleTarget !== null && lifecycleDialogCopy !== null}
        title={lifecycleDialogCopy?.title ?? ''}
        message={lifecycleDialogCopy?.message ?? ''}
        confirmLabel={lifecycleDialogCopy?.confirmLabel ?? 'Confirm'}
        cancelLabel={lifecycleDialogCopy?.cancelLabel ?? 'Cancel'}
        destructive={lifecycleDialogCopy?.destructive ?? false}
        icon={lifecycleDialogCopy?.icon}
        onConfirm={() => {
          void handleConfirmLifecycleAction();
        }}
        onCancel={() => setConfirmLifecycleTarget(null)}
      />

      <ConfirmDialog
        visible={activeConfirmRevokeTarget !== null}
        title="Revoke Warden Invitation?"
        message={
          activeConfirmRevokeTarget
            ? `This will immediately invalidate the invitation for ${formatIndianPhoneDisplay(activeConfirmRevokeTarget.invitedPhoneE164)}. They will not be able to join unless you send a new invitation.`
            : ''
        }
        confirmLabel="Revoke Invitation"
        cancelLabel="Keep Pending"
        destructive
        icon="warning"
        onConfirm={() => {
          void handleConfirmRevokeInvitation();
        }}
        onCancel={() => setConfirmRevokeTarget(null)}
      />
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: Spacing.lg,
  },
  blockHeader: {
    gap: Spacing.xs,
  },
  summaryRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.sm,
  },
  shareBannerTop: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  shareActions: {
    gap: Spacing.sm,
  },
  expiryBlock: {
    gap: Spacing.sm,
  },
  presetGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.sm,
  },
  presetChip: {
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    borderRadius: Radii.md,
    borderWidth: LayoutConstants.borderWidth,
    minHeight: 40,
    justifyContent: 'center',
    alignItems: 'center',
  },
  feedbackBanner: {
    gap: Spacing.sm,
    padding: Spacing.md,
    borderRadius: Radii.md,
    borderWidth: LayoutConstants.borderWidth,
  },
  feedbackTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    padding: Spacing.md,
    borderRadius: Radii.md,
    borderWidth: LayoutConstants.borderWidth,
  },
  bannerText: {
    flex: 1,
  },
  listStack: {
    gap: Spacing.md,
  },
  inviteCard: {
    gap: Spacing.md,
  },
  inviteTopRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  invitePhoneBlock: {
    flex: 1,
    minWidth: 160,
    gap: Spacing.xxs,
  },
  metaBlock: {
    paddingTop: Spacing.sm,
    borderTopWidth: LayoutConstants.borderWidth,
    gap: Spacing.xs,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
  },
  rowActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.sm,
  },
  rowActionsStacked: {
    flexDirection: 'column',
    alignItems: 'stretch',
  },
  rowActionButton: {
    flex: 1,
  },
});
