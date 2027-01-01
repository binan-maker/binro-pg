import { useRouter } from 'expo-router';
import { Activity, LogOut, Trash2 } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import { Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { FinanceFormScreenHeader } from '@/components/finance/finance-form-screen-header';
import {
  SettingsMenuList,
  type SettingsMenuItem,
} from '@/components/settings/settings-menu-list';
import { SignOutConfirmModal } from '@/components/settings/sign-out-confirm-modal';
import { BrandedScreenBackground } from '@/components/ui/branded-screen-background';
import { BrandedBackground, Colors, MaxContentWidth, Spacing } from '@/constants/theme';
import { useOwnerProfileSettings } from '@/hooks/use-owner-profile-settings';

function waitForModalDismiss(): Promise<void> {
  if (Platform.OS === 'web') {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    requestAnimationFrame(() => {
      setTimeout(resolve, 60);
    });
  });
}

export default function SecurityAndActivityScreen() {
  const router = useRouter();
  const { authEmail, effectivePersonalPhone, signOut } = useOwnerProfileSettings();
  const [confirmVisible, setConfirmVisible] = useState(false);
  const [isSigningOut, setIsSigningOut] = useState(false);
  const signingOutRef = useRef(false);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const loginIdentifier =
    authEmail ||
    (effectivePersonalPhone ? `+91 ${effectivePersonalPhone}` : 'your Google account');

  const items: readonly SettingsMenuItem[] = [
    {
      id: 'launch-analytics',
      title: 'App Launch Analytics',
      subtitle: 'Launch funnel, active users and startup timing',
      icon: Activity,
      onPress: () => router.push('/settings/launch-metrics'),
    },
    {
      id: 'account-data-removal',
      title: 'Account & Data Removal',
      subtitle: 'Review policy and request deletion of your data',
      icon: Trash2,
      onPress: () => router.push('/settings/account-data-removal'),
    },
    {
      id: 'log-out',
      title: 'Log out',
      subtitle: 'Sign out of this device safely',
      icon: LogOut,
      destructive: true,
      onPress: () => {
        if (!signingOutRef.current) {
          setConfirmVisible(true);
        }
      },
    },
  ];

  const handleConfirmSignOut = async () => {
    if (signingOutRef.current) return;
    signingOutRef.current = true;
    setIsSigningOut(true);
    // Dismiss the native Modal BEFORE signOut() clears session and unmounts this stack.
    setConfirmVisible(false);
    try {
      await waitForModalDismiss();
      await signOut();
    } finally {
      signingOutRef.current = false;
      if (isMountedRef.current) {
        setIsSigningOut(false);
      }
    }
  };

  return (
    <SafeAreaView edges={['top', 'left', 'right', 'bottom']} style={styles.safeArea}>
      <BrandedScreenBackground gradientId="securityActivityBgGrad" fadeHeight={220} />
      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}>
        <View style={styles.inner}>
          <FinanceFormScreenHeader
            title="Security & Activity"
            onBack={() => router.back()}
          />

          <View style={styles.accountBlock}>
            <Text style={styles.sectionTitle}>Account</Text>
            <Text style={styles.sectionSubtitle}>
              Logged in with {loginIdentifier}
            </Text>
          </View>

          <SettingsMenuList items={items} variant="cards" />
        </View>
      </ScrollView>

      <SignOutConfirmModal
        visible={confirmVisible}
        isSigningOut={isSigningOut}
        onCancel={() => setConfirmVisible(false)}
        onConfirm={() => {
          void handleConfirmSignOut();
        }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: BrandedBackground.baseColor,
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    alignItems: 'center',
    paddingHorizontal: Spacing.three,
    paddingBottom: Spacing.five,
  },
  inner: {
    width: '100%',
    maxWidth: MaxContentWidth,
    gap: Spacing.three,
  },
  accountBlock: {
    gap: 3,
    paddingHorizontal: 2,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: Colors.light.text,
  },
  sectionSubtitle: {
    fontSize: 13.5,
    lineHeight: 19,
    color: Colors.light.textSecondary,
  },
});
