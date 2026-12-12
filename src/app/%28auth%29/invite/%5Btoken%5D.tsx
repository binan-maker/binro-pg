import { useEffect, useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AuthBackButton } from '@/components/auth';
import { ScreenContainer, ScreenHeader } from '@/components/layout';
import { AppButton, ErrorState, LoadingState } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useRouteGuards } from '@/features/access';
import { extractInvitationToken, useWardenInvite } from '@/features/invitations';
import { useResponsiveLayout } from '@/hooks/use-responsive-layout';
import { useTheme } from '@/hooks/use-theme';
import { APP_ROUTES } from '@/types/navigation';

export default function InviteDeepLinkScreen() {
  const { colors, isDark } = useTheme();
  const layout = useResponsiveLayout();
  const { token } = useLocalSearchParams<{ token?: string | string[] }>();
  const { stageTokenFromDeepLink, cancelInviteFlow } = useWardenInvite();
  const guards = useRouteGuards();

  const rawParam = Array.isArray(token) ? token[0] : token;
  const candidate = typeof rawParam === 'string' ? rawParam : '';

  const extraction = useMemo(
    () => extractInvitationToken(candidate),
    [candidate]
  );

  useEffect(() => {
    if (!extraction.ok) {
      return;
    }
    const outcome = stageTokenFromDeepLink(candidate);
    if (outcome.ok) {
      router.replace(APP_ROUTES.INVITE);
    }
  }, [candidate, extraction.ok, stageTokenFromDeepLink]);

  if (!extraction.ok) {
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
          message={extraction.error}
          retryLabel="Enter Invitation Manually"
          onRetry={() => {
            cancelInviteFlow();
            router.replace(APP_ROUTES.INVITE);
          }}
        />
        <View style={styles.actions}>
          <AppButton
            label="Return to BinRo PG"
            variant="outline"
            fullWidth
            onPress={() => {
              cancelInviteFlow();
              router.replace(guards.defaultAuthenticatedDestination);
            }}
          />
        </View>
      </ScreenContainer>
    );
  }

  const heroTintBg = isDark ? '#111B24' : '#F3F7FE';

  return (
    <SafeAreaView
      edges={['top', 'left', 'right', 'bottom']}
      style={[styles.safeArea, { backgroundColor: heroTintBg }]}>
      <View
        style={[
          styles.container,
          {
            paddingHorizontal: layout.horizontalPadding,
            paddingTop: layout.isCompactHeight ? Spacing.md : Spacing.lg,
            backgroundColor: colors.surface,
          },
        ]}>
        <View style={[styles.topRow, { maxWidth: layout.authMaxWidth }]}>
          <AuthBackButton
            accessibilityLabel="Back"
            onPress={() => {
              cancelInviteFlow();
              router.replace(guards.defaultAuthenticatedDestination);
            }}
          />
        </View>
        <View style={styles.centerContent}>
          <LoadingState
            title="Opening invitation..."
            description="Preparing your BinRo PG warden invitation."
          />
        </View>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
  },
  container: {
    flex: 1,
  },
  topRow: {
    width: '100%',
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
  },
  centerContent: {
    flex: 1,
    justifyContent: 'center',
  },
  actions: {
    gap: Spacing.sm,
  },
});
