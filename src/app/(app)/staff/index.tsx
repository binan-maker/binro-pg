import { useEffect, useRef, useState } from 'react';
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
} from '@/components/ui';
import { LayoutConstants, Radii, Spacing } from '@/constants/theme';
import { PropertySwitcherCard, useAccess, usePermissions } from '@/features/access';
import { formatIndianPhoneDisplay, useAuth } from '@/features/auth';
import {
  INVITATION_EXPIRY_DEFAULT_HOURS,
  INVITATION_EXPIRY_PRESETS,
  type OwnerInvitationsSnapshot,
  type ShareableInvitationSummary,
  type WardenInvitationDisplayStatus,
  type WardenInvitationRecord,
  createOwnerInvitationsController,
  formatInvitationDateTime,
  resolveSingletonInvitationClient,
  shareWardenInvitationMessage,
  validateCreateInvitationInput,
} from '@/features/invitations';
import { useTheme } from '@/hooks/use-theme';
import type { SemanticTone } from '@/types/common';

const STATUS_BADGE_MAP: Record<
  WardenInvitationDisplayStatus,
  { label: string; tone: SemanticTone }
> = {
  pending: { label: 'Pending', tone: 'info' },
  accepted: { label: 'Accepted', tone: 'success' },
  revoked: { label: 'Revoked', tone: 'error' },
  expired: { label: 'Expired', tone: 'neutral' },
};

export default function StaffScreen() {
  const { colors } = useTheme();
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

  const actionBusyRef = useRef(false);

  useEffect(() => {
    const unsubscribe = controller.subscribe((next) => {
      setSnapshot(next);
    });
    return () => {
      unsubscribe();
      controller.dispose();
    };
  }, [controller]);

  const canManageInvitesForActiveProperty =
    !isAuthLoading &&
    isAuthenticated &&
    Boolean(user?.id) &&
    accessStatus === 'owner' &&
    permissions.canManageInvitations &&
    activeProperty?.role === 'owner' &&
    activeProperty.status === 'active';

  const ownerPropertyId = canManageInvitesForActiveProperty
    ? activeProperty.id
    : null;
  const ownerPropertyName = canManageInvitesForActiveProperty
    ? activeProperty.name
    : null;

  useEffect(() => {
    if (ownerPropertyId) {
      controller.setProperty(ownerPropertyId, ownerPropertyName);
    } else {
      controller.setProperty(null, null);
    }
  }, [controller, ownerPropertyId, ownerPropertyName]);

  const effectiveHoursValue: number | string =
    selectedPresetHours === 'custom' ? customHoursInput : selectedPresetHours;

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

  const handleRefresh = async (fromPull = false) => {
    if (fromPull) {
      setIsRefreshingPull(true);
    }
    try {
      await controller.refreshInvitations();
    } finally {
      if (fromPull) {
        setIsRefreshingPull(false);
      }
    }
  };

  const handleConfirmRevoke = async () => {
    const target = confirmRevokeTarget;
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

  if (!canManageInvitesForActiveProperty || !activeProperty) {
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

  return (
    <ScreenContainer
      refreshControl={
        <RefreshControl
          refreshing={isRefreshingPull}
          onRefresh={() => {
            void handleRefresh(true);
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
            void handleRefresh(false);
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
            void handleRefresh(false);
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
            const badge = STATUS_BADGE_MAP[invitation.status];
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
        visible={confirmRevokeTarget !== null}
        title="Revoke Warden Invitation?"
        message={
          confirmRevokeTarget
            ? `This will immediately invalidate the invitation for ${formatIndianPhoneDisplay(confirmRevokeTarget.invitedPhoneE164)}. They will not be able to join unless you send a new invitation.`
            : ''
        }
        confirmLabel="Revoke Invitation"
        cancelLabel="Keep Pending"
        destructive
        icon="warning"
        onConfirm={() => {
          void handleConfirmRevoke();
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
  shareBannerTop: {
    flexDirection: 'row',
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
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: Spacing.md,
  },
  invitePhoneBlock: {
    flex: 1,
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
    gap: Spacing.sm,
  },
  rowActionButton: {
    flex: 1,
  },
});
