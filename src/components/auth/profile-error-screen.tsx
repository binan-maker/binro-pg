import { AlertTriangle, LogOut, RefreshCw } from 'lucide-react-native';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { BrandedScreenBackground } from '@/components/ui/branded-screen-background';
import { BrandedBackground, Colors, Spacing } from '@/constants/theme';
import { useAuth } from '@/context/auth-context';

/**
 * Fail-closed recovery screen shown when the authenticated user's profile
 * cannot be verified from Supabase (network error, permission error, or missing table).
 * Never permits access to Home while onboarding completion is unresolved.
 */
export function ProfileErrorScreen() {
  const { profileError, refreshProfile, signOut } = useAuth();

  return (
    <SafeAreaView edges={['top', 'right', 'bottom', 'left']} style={styles.safeArea}>
      <BrandedScreenBackground gradientId="profileErrorBgGrad" />
      <View style={styles.container}>
        <View style={styles.card}>
          <View style={styles.iconWrap}>
            <AlertTriangle size={26} color={Colors.light.expense} strokeWidth={2} />
          </View>

          <Text style={styles.title} accessibilityRole="header">
            Unable to verify your profile
          </Text>

          <Text style={styles.message} accessibilityRole="alert">
            {profileError ??
              'We could not confirm your account profile right now. Please try again.'}
          </Text>

          <View style={styles.actions}>
            <Pressable
              onPress={() => {
                void refreshProfile();
              }}
              accessibilityRole="button"
              accessibilityLabel="Retry loading profile"
              style={({ pressed }) => [styles.primaryButton, pressed && styles.pressed]}>
              <RefreshCw size={16} color={Colors.light.surface} strokeWidth={2.2} />
              <Text style={styles.primaryButtonText}>Try Again</Text>
            </Pressable>

            <Pressable
              onPress={() => {
                void signOut();
              }}
              accessibilityRole="button"
              accessibilityLabel="Sign Out"
              style={({ pressed }) => [styles.secondaryButton, pressed && styles.pressed]}>
              <LogOut size={16} color={Colors.light.primary} strokeWidth={2} />
              <Text style={styles.secondaryButtonText}>Sign Out</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: BrandedBackground.baseColor,
  },
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Spacing.four,
  },
  card: {
    width: '100%',
    maxWidth: 400,
    backgroundColor: Colors.light.surface,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: Colors.light.outline,
    paddingHorizontal: Spacing.four,
    paddingVertical: Spacing.four,
    alignItems: 'center',
    gap: Spacing.two + 4,
  },
  iconWrap: {
    width: 52,
    height: 52,
    borderRadius: 16,
    backgroundColor: Colors.light.expenseMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    fontSize: 19,
    lineHeight: 24,
    fontWeight: '600',
    color: Colors.light.text,
    textAlign: 'center',
  },
  message: {
    fontSize: 14,
    lineHeight: 20,
    color: Colors.light.textSecondary,
    textAlign: 'center',
  },
  actions: {
    width: '100%',
    marginTop: Spacing.two,
    gap: Spacing.two,
  },
  primaryButton: {
    minHeight: 48,
    borderRadius: 12,
    backgroundColor: Colors.light.primary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.two,
    paddingHorizontal: Spacing.four,
  },
  primaryButtonText: {
    fontSize: 15,
    fontWeight: '600',
    color: Colors.light.surface,
  },
  secondaryButton: {
    minHeight: 46,
    borderRadius: 12,
    backgroundColor: Colors.light.primaryMuted,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.two,
    paddingHorizontal: Spacing.four,
  },
  secondaryButtonText: {
    fontSize: 15,
    fontWeight: '600',
    color: Colors.light.primary,
  },
  pressed: {
    opacity: 0.76,
  },
});
