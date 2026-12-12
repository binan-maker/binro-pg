import { useEffect, useMemo, useRef, useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';

import { IndianPhoneField } from '@/components/auth';
import { ScreenContainer, ScreenHeader } from '@/components/layout';
import {
  AppButton,
  AppIcon,
  AppInput,
  AppText,
  ErrorState,
  LoadingState,
  StatusBadge,
  SurfaceCard,
} from '@/components/ui';
import { LayoutConstants, Radii, Spacing } from '@/constants/theme';
import { useAccess, useRouteGuards } from '@/features/access';
import {
  DEFAULT_PHONE_COUNTRY,
  formatIndianPhoneDisplay,
  normalizeIndianPhoneNumber,
  useAuth,
} from '@/features/auth';
import {
  type InvitationErrorCategory,
  extractInvitationToken,
  formatInvitationDateTime,
  useWardenInvite,
} from '@/features/invitations';
import { useResponsiveLayout } from '@/hooks/use-responsive-layout';
import { useTheme } from '@/hooks/use-theme';
import type { SemanticTone } from '@/types/common';
import { APP_ROUTES } from '@/types/navigation';

function getErrorPresentation(category: InvitationErrorCategory | null): {
  badgeLabel: string;
  tone: SemanticTone;
  title: string;
} {
  switch (category) {
    case 'phone_mismatch':
      return {
        badgeLabel: 'Wrong Mobile Number',
        tone: 'warning',
        title: 'Signed in with a different number',
      };
    case 'expired':
      return {
        badgeLabel: 'Expired',
        tone: 'neutral',
        title: 'Invitation has expired',
      };
    case 'revoked':
      return {
        badgeLabel: 'Revoked',
        tone: 'error',
        title: 'Invitation was revoked',
      };
    case 'already_accepted':
      return {
        badgeLabel: 'Already Accepted',
        tone: 'info',
        title: 'Invitation already used',
      };
    case 'invalid_token':
      return {
        badgeLabel: 'Invalid Link',
        tone: 'error',
        title: 'Invitation link is invalid',
      };
    case 'owner_self_accept':
      return {
        badgeLabel: 'Not Allowed',
        tone: 'warning',
        title: 'Property owner cannot accept',
      };
    case 'existing_membership':
      return {
        badgeLabel: 'Already a Member',
        tone: 'info',
        title: 'Existing property membership',
      };
    case 'inactive_property':
      return {
        badgeLabel: 'Inactive Property',
        tone: 'warning',
        title: 'Property is not active',
      };
    case 'auth':
      return {
        badgeLabel: 'Sign In Needed',
        tone: 'warning',
        title: 'Mobile verification required',
      };
    case 'network':
      return {
        badgeLabel: 'Connection Issue',
        tone: 'warning',
        title: 'Unable to reach BinRo PG',
      };
    case 'config':
      return {
        badgeLabel: 'Service Unavailable',
        tone: 'error',
        title: 'Service configuration error',
      };
    default:
      return {
        badgeLabel: 'Invitation Issue',
        tone: 'error',
        title: 'Could not accept invitation',
      };
  }
}

export default function InviteScreen() {
  const { colors } = useTheme();
  const layout = useResponsiveLayout();
  const { token: queryTokenParam } = useLocalSearchParams<{
    token?: string | string[];
  }>();
  const {
    user,
    isLoading: isAuthLoading,
    isAuthenticated,
    authFlowDraft,
    setAuthFlowDraft,
    sendPhoneOtp,
    recordPreAuthConsent,
    clearAuthError,
    signOut,
  } = useAuth();
  const {
    hasPendingToken,
    tokenRevision,
    acceptanceStatus,
    acceptedResult,
    errorMessage,
    errorCategory,
    isSubmitting,
    stageTokenFromDeepLink,
    submitManualInvitationInput,
    acceptPendingInvitation,
    clearAcceptanceError,
    cancelInviteFlow,
  } = useWardenInvite();
  const {
    status: accessStatus,
    properties: authorizedProperties,
    activePropertyId,
    isRefreshing: isAccessRefreshing,
    errorMessage: accessErrorMessage,
    refreshAccess,
    switchActiveProperty,
  } = useAccess();
  const guards = useRouteGuards();

  const [manualInput, setManualInput] = useState('');
  const [manualError, setManualError] = useState<string | null>(null);
  const [invitedPhoneDigits, setInvitedPhoneDigits] = useState(() =>
    authFlowDraft?.origin === 'invite' ? authFlowDraft.phoneDigits : ''
  );
  const [invitedPhoneError, setInvitedPhoneError] = useState<string | null>(null);
  const [isSendingInviteOtp, setIsSendingInviteOtp] = useState(false);
  const [isSwitchingAccount, setIsSwitchingAccount] = useState(false);
  const [isConfirmingAccess, setIsConfirmingAccess] = useState(false);

  const lastAutoAttemptKeyRef = useRef<string | null>(null);
  const actionBusyRef = useRef(false);

  // Support optional binro-pg://invite?token=... query parameter by staging into memory and scrubbing URL.
  const rawQueryToken = Array.isArray(queryTokenParam)
    ? queryTokenParam[0]
    : queryTokenParam;

  const queryTokenOutcome = useMemo(() => {
    if (typeof rawQueryToken !== 'string' || rawQueryToken.trim().length === 0) {
      return null;
    }
    return extractInvitationToken(rawQueryToken);
  }, [rawQueryToken]);

  useEffect(() => {
    if (
      typeof rawQueryToken === 'string' &&
      queryTokenOutcome?.ok
    ) {
      const outcome = stageTokenFromDeepLink(rawQueryToken);
      if (outcome.ok) {
        router.replace(APP_ROUTES.INVITE);
      }
    }
  }, [rawQueryToken, queryTokenOutcome, stageTokenFromDeepLink]);

  useEffect(() => {
    if (
      !hasPendingToken ||
      isAuthLoading ||
      !isAuthenticated ||
      !user?.id ||
      acceptanceStatus !== 'staged'
    ) {
      return;
    }

    const attemptKey = `${user.id}:${tokenRevision}`;
    if (lastAutoAttemptKeyRef.current === attemptKey) {
      return;
    }

    lastAutoAttemptKeyRef.current = attemptKey;
    void acceptPendingInvitation();
  }, [
    hasPendingToken,
    isAuthLoading,
    isAuthenticated,
    user?.id,
    acceptanceStatus,
    tokenRevision,
    acceptPendingInvitation,
  ]);

  const handleManualSubmit = () => {
    if (actionBusyRef.current || isSubmitting) {
      return;
    }

    const outcome = submitManualInvitationInput(manualInput);
    if (!outcome.ok) {
      setManualError(outcome.error);
      return;
    }

    // Clear raw input immediately once staged in memory.
    setManualInput('');
    setManualError(null);
    lastAutoAttemptKeyRef.current = null;
  };

  const handleSwitchAccount = async () => {
    if (actionBusyRef.current || isSwitchingAccount || isSubmitting) {
      return;
    }

    actionBusyRef.current = true;
    setIsSwitchingAccount(true);
    try {
      clearAcceptanceError();
      const result = await signOut();
      if (result.ok) {
        lastAutoAttemptKeyRef.current = null;
        router.replace(APP_ROUTES.SIGN_IN);
      }
    } finally {
      actionBusyRef.current = false;
      setIsSwitchingAccount(false);
    }
  };

  const handleCancelFlow = () => {
    if (
      actionBusyRef.current ||
      isSubmitting ||
      isSendingInviteOtp ||
      isSwitchingAccount ||
      isConfirmingAccess
    ) {
      return;
    }
    lastAutoAttemptKeyRef.current = null;
    setManualInput('');
    setManualError(null);
    setInvitedPhoneDigits('');
    setInvitedPhoneError(null);
    cancelInviteFlow();
    router.replace(guards.defaultAuthenticatedDestination);
  };

  const handleSendInviteOtp = async () => {
    if (actionBusyRef.current || isSendingInviteOtp || isSubmitting) {
      return;
    }

    const validation = normalizeIndianPhoneNumber(invitedPhoneDigits);
    if (!validation.isValid) {
      setInvitedPhoneError(validation.error);
      return;
    }

    const platformTag =
      Platform.OS === 'ios' ? 'ios' : Platform.OS === 'web' ? 'web' : 'android';

    actionBusyRef.current = true;
    setIsSendingInviteOtp(true);
    setInvitedPhoneError(null);
    clearAuthError();

    try {
      const consentOutcome = await recordPreAuthConsent({
        phoneInput: validation.e164,
        accepted: true,
        platform: platformTag,
      });

      if (!consentOutcome.ok) {
        setInvitedPhoneError(consentOutcome.error);
        return;
      }

      const result = await sendPhoneOtp(validation.e164);
      if (result.ok) {
        setAuthFlowDraft({
          origin: 'invite',
          phoneDigits: validation.localNumber,
          phoneE164: result.normalizedPhone ?? validation.e164,
          ownerFullName: '',
          consentAccepted: true,
        });
        router.push(APP_ROUTES.VERIFY_OTP);
      } else {
        setInvitedPhoneError(result.error ?? 'Unable to send OTP right now.');
      }
    } finally {
      actionBusyRef.current = false;
      setIsSendingInviteOtp(false);
    }
  };

  if (queryTokenOutcome && !queryTokenOutcome.ok) {
    return (
      <ScreenContainer
        centered
        maxWidth={layout.authMaxWidth}
        header={
          <ScreenHeader
            title="Warden Invitation"
            subtitle="Invalid invitation link"
            showBack
            maxWidth={layout.authMaxWidth}
          />
        }>
        <ErrorState
          title="Invitation link could not be opened"
          message={queryTokenOutcome.error}
          retryLabel="Enter Invitation Manually"
          onRetry={() => {
            cancelInviteFlow();
            router.replace(APP_ROUTES.INVITE);
          }}
        />
        <AppButton
          label="Return to BinRo PG"
          variant="outline"
          fullWidth
          onPress={handleCancelFlow}
        />
      </ScreenContainer>
    );
  }

  if (acceptanceStatus === 'accepted' && acceptedResult) {
    const verifiedMembershipProperty = authorizedProperties.find(
      (item) =>
        item.id === acceptedResult.propertyId && item.status === 'active'
    );

    if (!verifiedMembershipProperty && (accessStatus === 'loading' || isAccessRefreshing || isConfirmingAccess)) {
      return (
        <ScreenContainer
          centered
          maxWidth={layout.authMaxWidth}
          header={
            <ScreenHeader
              title="Activating Access"
              subtitle="Confirming property membership"
              maxWidth={layout.authMaxWidth}
            />
          }>
          <LoadingState
            title="Activating your warden access..."
            description={`Verifying active membership for ${acceptedResult.propertyName}.`}
          />
        </ScreenContainer>
      );
    }

    if (!verifiedMembershipProperty) {
      return (
        <ScreenContainer
          centered
          maxWidth={layout.authMaxWidth}
          header={
            <ScreenHeader
              title="Warden Invitation"
              subtitle="Membership confirmation pending"
              showBack
              maxWidth={layout.authMaxWidth}
            />
          }>
          <ErrorState
            title="Confirming your warden membership"
            message={
              accessErrorMessage ??
              `Your invitation for ${acceptedResult.propertyName} was accepted, and we are confirming your active property access.`
            }
            retryLabel="Retry Access Check"
            onRetry={() => {
              void refreshAccess({
                forceFresh: true,
                preferredPropertyId: acceptedResult.propertyId,
              });
            }}
          />
          <AppButton
            label="Sign Out"
            variant="outline"
            loading={isSwitchingAccount}
            disabled={isSwitchingAccount}
            fullWidth
            onPress={() => {
              void handleSwitchAccount();
            }}
          />
        </ScreenContainer>
      );
    }

    return (
      <ScreenContainer
        centered
        maxWidth={layout.authMaxWidth}
        header={
          <ScreenHeader
            title="Invitation Accepted"
            subtitle="Warden access verified"
            maxWidth={layout.authMaxWidth}
          />
        }>
        <SurfaceCard style={{ ...styles.card, padding: layout.cardPadding }}>
          <View style={styles.headerBlock}>
            <StatusBadge label="Warden Active" tone="success" />
            <AppText variant="heading" color="textPrimary">
              Welcome to {acceptedResult.propertyName}
            </AppText>
            <AppText variant="body" color="textSecondary">
              Your active warden access has been verified. You can now open BinRo PG for this property.
            </AppText>
          </View>

          <SurfaceCard subtle style={styles.summaryCard}>
            <View style={styles.summaryRow}>
              <AppText variant="caption" color="textSecondary">
                PG / Property
              </AppText>
              <AppText variant="bodyMedium" color="textPrimary">
                {verifiedMembershipProperty.name}
              </AppText>
            </View>
            <View style={styles.summaryRow}>
              <AppText variant="caption" color="textSecondary">
                Assigned Role
              </AppText>
              <AppText variant="bodyMedium" color="textPrimary">
                Warden
              </AppText>
            </View>
            <View style={styles.summaryRow}>
              <AppText variant="caption" color="textSecondary">
                Activated On
              </AppText>
              <AppText variant="bodyMedium" color="textPrimary">
                {formatInvitationDateTime(acceptedResult.acceptedAt)}
              </AppText>
            </View>
          </SurfaceCard>

          <AppButton
            label="Continue to BinRo PG"
            loading={isConfirmingAccess}
            disabled={isConfirmingAccess}
            fullWidth
            onPress={() => {
              void (async () => {
                if (actionBusyRef.current) {
                  return;
                }
                actionBusyRef.current = true;
                setIsConfirmingAccess(true);
                try {
                  if (activePropertyId !== acceptedResult.propertyId) {
                    const switchRes = await switchActiveProperty(
                      acceptedResult.propertyId
                    );
                    if (!switchRes.ok) {
                      return;
                    }
                  }
                  cancelInviteFlow();
                  router.replace(APP_ROUTES.HOME);
                } finally {
                  actionBusyRef.current = false;
                  setIsConfirmingAccess(false);
                }
              })();
            }}
          />
        </SurfaceCard>
      </ScreenContainer>
    );
  }

  if (isAuthLoading && hasPendingToken) {
    return (
      <ScreenContainer
        centered
        maxWidth={layout.authMaxWidth}
        header={
          <ScreenHeader
            title="Warden Invitation"
            subtitle="Checking sign-in state"
            showBack
            maxWidth={layout.authMaxWidth}
          />
        }>
        <LoadingState
          title="Checking your session..."
          description="Restoring your sign-in session before verifying this invitation."
        />
      </ScreenContainer>
    );
  }

  if (acceptanceStatus === 'accepting' || isSubmitting) {
    return (
      <ScreenContainer
        centered
        maxWidth={layout.authMaxWidth}
        header={
          <ScreenHeader
            title="Warden Invitation"
            subtitle="Verifying invitation"
            maxWidth={layout.authMaxWidth}
          />
        }>
        <LoadingState
          title="Accepting warden invitation..."
          description="Verifying your invited phone number and activating property access."
        />
      </ScreenContainer>
    );
  }

  if (acceptanceStatus === 'error' && errorMessage) {
    const info = getErrorPresentation(errorCategory);
    const isPhoneMismatch = errorCategory === 'phone_mismatch';
    const isAuthIssue = errorCategory === 'auth';
    const isRetryable =
      hasPendingToken && (errorCategory === 'network' || errorCategory === 'unknown');

    return (
      <ScreenContainer
        centered
        maxWidth={layout.authMaxWidth}
        header={
          <ScreenHeader
            title="Warden Invitation"
            subtitle={info.title}
            showBack
            maxWidth={layout.authMaxWidth}
          />
        }>
        {isRetryable ? (
          <>
            <ErrorState
              title={info.title}
              message={errorMessage}
              retryLabel="Try Again"
              onRetry={() => {
                void acceptPendingInvitation();
              }}
            />
            <AppButton
              label="Cancel Invitation"
              variant="outline"
              fullWidth
              onPress={handleCancelFlow}
            />
          </>
        ) : (
          <SurfaceCard style={{ ...styles.card, padding: layout.cardPadding }}>
            <View style={styles.headerBlock}>
              <StatusBadge label={info.badgeLabel} tone={info.tone} />
              <AppText variant="heading" color="textPrimary">
                {info.title}
              </AppText>
              <AppText variant="body" color="textSecondary">
                {errorMessage}
              </AppText>
            </View>

            {isPhoneMismatch && user?.phone ? (
              <SurfaceCard subtle style={styles.summaryCard}>
                <AppText variant="caption" color="textSecondary">
                  Currently Signed In As
                </AppText>
                <AppText variant="bodyMedium" color="textPrimary">
                  {formatIndianPhoneDisplay(user.phone)}
                </AppText>
              </SurfaceCard>
            ) : null}

            <View style={styles.actionStack}>
              {isPhoneMismatch || isAuthIssue ? (
                <AppButton
                  label="Sign Out & Use Invited Number"
                  loading={isSwitchingAccount}
                  disabled={isSwitchingAccount}
                  fullWidth
                  onPress={() => {
                    void handleSwitchAccount();
                  }}
                />
              ) : (
                <AppButton
                  label="Enter Another Invitation"
                  fullWidth
                  onPress={() => {
                    lastAutoAttemptKeyRef.current = null;
                    cancelInviteFlow();
                  }}
                />
              )}

              <AppButton
                label="Cancel & Return to Home"
                variant="outline"
                disabled={isSwitchingAccount}
                fullWidth
                onPress={handleCancelFlow}
              />
            </View>
          </SurfaceCard>
        )}
      </ScreenContainer>
    );
  }

  if (hasPendingToken && !isAuthenticated) {
    const isInvitedPhoneValid =
      normalizeIndianPhoneNumber(invitedPhoneDigits).isValid;

    return (
      <ScreenContainer
        centered
        maxWidth={layout.authMaxWidth}
        header={
          <ScreenHeader
            title="Warden Invitation"
            subtitle="Verify your invited mobile number"
            showBack
            maxWidth={layout.authMaxWidth}
          />
        }>
        <SurfaceCard style={{ ...styles.card, padding: layout.cardPadding }}>
          <View style={styles.headerBlock}>
            <StatusBadge label="Invitation Verified" tone="info" />
            <AppText variant="heading" color="textPrimary">
              Join your assigned PG
            </AppText>
            <AppText variant="body" color="textSecondary">
              Enter the Indian mobile number (+91) invited by your PG owner.
              After verifying OTP, your assigned property workspace will open
              automatically.
            </AppText>
          </View>

          <IndianPhoneField
            label="Invited Mobile Number"
            showLabel
            value={invitedPhoneDigits}
            country={DEFAULT_PHONE_COUNTRY}
            editable={!isSendingInviteOtp}
            onChangeDigits={(nextDigits) => {
              setInvitedPhoneDigits(nextDigits);
              if (invitedPhoneError) setInvitedPhoneError(null);
              clearAuthError();
            }}
            onSubmitEditing={() => {
              if (isInvitedPhoneValid && !isSendingInviteOtp) {
                void handleSendInviteOtp();
              }
            }}
            errorText={invitedPhoneError}
          />

          <View style={styles.actionStack}>
            <AppButton
              label="Send OTP"
              loading={isSendingInviteOtp}
              disabled={!isInvitedPhoneValid || isSendingInviteOtp}
              fullWidth
              onPress={() => {
                void handleSendInviteOtp();
              }}
            />
            <AppButton
              label="Cancel Invitation"
              variant="outline"
              disabled={isSendingInviteOtp}
              fullWidth
              onPress={handleCancelFlow}
            />
          </View>
        </SurfaceCard>
      </ScreenContainer>
    );
  }

  return (
    <ScreenContainer
      centered
      maxWidth={layout.authMaxWidth}
      header={
        <ScreenHeader
          title="Warden Invitation"
          subtitle="Join a PG property"
          showBack
          maxWidth={layout.authMaxWidth}
        />
      }>
      <SurfaceCard style={{ ...styles.card, padding: layout.cardPadding }}>
        <View style={styles.headerBlock}>
          <StatusBadge label="Warden Access" tone="info" />
          <AppText variant="heading" color="textPrimary">
            Accept a warden invitation
          </AppText>
          <AppText variant="body" color="textSecondary">
            Open the invitation link shared by your PG owner, or paste the invitation link below to verify your invited mobile number.
          </AppText>
        </View>

        {manualError ? (
          <View
            accessibilityLiveRegion="polite"
            style={[
              styles.errorBanner,
              {
                backgroundColor: colors.errorSurface,
                borderColor: colors.errorBorder,
              },
            ]}>
            <AppIcon name="error" size="sm" color={colors.error} />
            <AppText variant="caption" color="error" style={styles.bannerText}>
              {manualError}
            </AppText>
          </View>
        ) : null}

        <AppInput
          label="Invitation Link or Code"
          required
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="done"
          value={manualInput}
          onChangeText={(text) => {
            setManualInput(text);
            if (manualError) setManualError(null);
          }}
          onSubmitEditing={handleManualSubmit}
          placeholder="binro-pg://invite/..."
          helperText="Paste the invitation link sent by your PG owner."
        />

        <View style={styles.actionStack}>
          <AppButton
            label="Continue"
            fullWidth
            onPress={handleManualSubmit}
          />
          {!isAuthenticated ? (
            <AppButton
              label="Sign In Instead"
              variant="outline"
              fullWidth
              onPress={() => router.push(APP_ROUTES.SIGN_IN)}
            />
          ) : (
            <AppButton
              label="Return to BinRo PG"
              variant="ghost"
              fullWidth
              onPress={() => router.replace(guards.defaultAuthenticatedDestination)}
            />
          )}
        </View>
      </SurfaceCard>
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
  summaryCard: {
    gap: Spacing.sm,
  },
  summaryRow: {
    gap: Spacing.xxs,
  },
  actionStack: {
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
});
