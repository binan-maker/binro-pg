import {
  ActivityIndicator,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { GoogleLogo } from '@/components/auth/google-logo';
import { Colors, Spacing } from '@/constants/theme';
import { useAuth } from '@/context/auth-context';

/**
 * Minimal Login Screen for Phase 7.
 * Contains ONLY two visual elements:
 * 1. Centered BinRo PG brand logo wordmark.
 * 2. Centered "Continue with Google" button (with optional error text only when an error occurs).
 */
export function LoginScreen() {
  const { signInWithGoogle, isAuthenticating, authError } = useAuth();

  return (
    <SafeAreaView edges={['top', 'right', 'bottom', 'left']} style={styles.safeArea}>
      <View style={styles.container}>
        <Text style={styles.brandWordmark} accessibilityRole="header">
          BinRo PG
        </Text>

        <View style={styles.buttonSection}>
          <Pressable
            onPress={() => {
              void signInWithGoogle();
            }}
            disabled={isAuthenticating}
            accessibilityRole="button"
            accessibilityLabel="Continue with Google"
            accessibilityState={{ busy: isAuthenticating, disabled: isAuthenticating }}
            style={({ pressed }) => [
              styles.googleButton,
              isAuthenticating && styles.googleButtonDisabled,
              pressed && !isAuthenticating && styles.googleButtonPressed,
            ]}>
            {isAuthenticating ? (
              <ActivityIndicator size="small" color={Colors.light.primary} />
            ) : (
              <GoogleLogo size={20} />
            )}
            <Text style={styles.googleButtonText}>Continue with Google</Text>
          </Pressable>

          {authError ? (
            <Text
              style={styles.errorText}
              accessibilityRole="alert"
              accessibilityLiveRegion="polite">
              {authError}
            </Text>
          ) : null}
        </View>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: Colors.light.background,
  },
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Spacing.four,
    gap: Spacing.five,
  },
  brandWordmark: {
    fontSize: 38,
    lineHeight: 44,
    fontWeight: '800',
    letterSpacing: -0.8,
    color: Colors.light.primary,
    textAlign: 'center',
  },
  buttonSection: {
    width: '100%',
    maxWidth: 320,
    alignItems: 'center',
    gap: Spacing.three,
  },
  googleButton: {
    width: '100%',
    minHeight: 52,
    paddingHorizontal: Spacing.four,
    paddingVertical: 14,
    borderRadius: 12,
    backgroundColor: Colors.light.surface,
    borderWidth: 1,
    borderColor: '#DADCE0',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    ...Platform.select({
      ios: {
        shadowColor: '#000000',
        shadowOffset: { width: 0, height: 1 },
        shadowOpacity: 0.06,
        shadowRadius: 3,
      },
      android: {
        elevation: 1,
      },
      web: {
        boxShadow: '0 1px 2px rgba(0, 0, 0, 0.06)',
        cursor: 'pointer',
      },
    }),
  },
  googleButtonDisabled: {
    opacity: 0.72,
  },
  googleButtonPressed: {
    backgroundColor: '#F8F9FA',
  },
  googleButtonText: {
    fontSize: 16,
    lineHeight: 20,
    fontWeight: '600',
    color: '#1F1F1F',
  },
  errorText: {
    fontSize: 13,
    lineHeight: 19,
    color: Colors.light.expenseText,
    textAlign: 'center',
  },
});
