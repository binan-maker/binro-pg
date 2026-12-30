import { useRouter } from 'expo-router';
import {
  Briefcase,
  FileSignature,
  LogOut,
  ScrollText,
  Settings,
  ShieldCheck,
  UserRoundPen,
  Wallet,
} from 'lucide-react-native';
import { useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import {
  SettingsMenuList,
  type SettingsMenuItem,
} from '@/components/settings/settings-menu-list';
import { Colors, MaxContentWidth, Radius, Spacing, Typography } from '@/constants/theme';
import { useAuth } from '@/context/auth-context';

export default function SettingsScreen() {
  const router = useRouter();
  const { user, signOut } = useAuth();
  const [confirmVisible, setConfirmVisible] = useState(false);
  const [isSigningOut, setIsSigningOut] = useState(false);

  const handleConfirmSignOut = async () => {
    if (isSigningOut) return;
    setIsSigningOut(true);
    try {
      await signOut();
      setConfirmVisible(false);
    } finally {
      setIsSigningOut(false);
    }
  };

  const items: readonly SettingsMenuItem[] = [
    {
      id: 'edit-profile',
      title: 'Edit Profile',
      icon: UserRoundPen,
      onPress: () => router.push('/settings/edit-profile'),
    },
    {
      id: 'business-profile',
      title: 'Business Profile',
      icon: Briefcase,
      onPress: () => router.push('/settings/business-profile'),
    },
    {
      id: 'due-payment-settings',
      title: 'Due Payment Settings',
      icon: Wallet,
      onPress: () => router.push('/settings/due-payment-settings'),
    },
    {
      id: 'agreement-management',
      title: 'Agreement Management',
      icon: FileSignature,
      onPress: () => router.push('/settings/agreement-management'),
    },
    {
      id: 'rules-and-templates',
      title: 'Rules and Templates',
      icon: ScrollText,
      onPress: () => router.push('/settings/rules-and-templates'),
    },
    {
      id: 'security-and-activity',
      title: 'Security and Activity',
      icon: ShieldCheck,
      onPress: () => router.push('/settings/security-and-activity'),
    },
    {
      id: 'general-settings',
      title: 'General Settings',
      icon: Settings,
      onPress: () => router.push('/settings/general'),
    },
  ];

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={styles.safeArea}>
      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}>
        <View style={styles.inner}>
          <View style={styles.header}>
            <Text style={styles.brand}>BinRo PG</Text>
            <Text style={styles.title}>Settings</Text>
          </View>

          <SettingsMenuList items={items} />

          <View style={styles.signOutCard}>
            <Pressable
              onPress={() => setConfirmVisible(true)}
              accessibilityRole="button"
              accessibilityLabel="Sign Out"
              style={({ pressed }) => [styles.signOutRow, pressed && styles.signOutRowPressed]}>
              <View style={styles.signOutIconWrap}>
                <LogOut size={19} color={Colors.light.expenseText} strokeWidth={2} />
              </View>
              <View style={styles.signOutTextBlock}>
                <Text style={styles.signOutTitle}>Sign Out</Text>
                {user?.email ? (
                  <Text style={styles.signOutSubtitle} numberOfLines={1}>
                    {user.email}
                  </Text>
                ) : null}
              </View>
            </Pressable>
          </View>
        </View>
      </ScrollView>

      <Modal
        visible={confirmVisible}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={() => {
          if (!isSigningOut) setConfirmVisible(false);
        }}>
        <View style={styles.modalBackdrop}>
          <Pressable
            style={styles.modalScrimPress}
            onPress={() => {
              if (!isSigningOut) setConfirmVisible(false);
            }}
            accessibilityLabel="Cancel sign out"
          />
          <View style={styles.modalCard} accessibilityRole="alert">
            <Text style={styles.modalTitle}>Sign out of BinRo PG?</Text>
            <Text style={styles.modalMessage}>
              You can sign back in anytime using your Google account.
            </Text>

            <View style={styles.modalActions}>
              <Pressable
                onPress={() => setConfirmVisible(false)}
                disabled={isSigningOut}
                accessibilityRole="button"
                accessibilityLabel="Cancel"
                style={({ pressed }) => [
                  styles.cancelButton,
                  pressed && !isSigningOut && styles.cancelButtonPressed,
                ]}>
                <Text style={styles.cancelButtonText}>Cancel</Text>
              </Pressable>

              <Pressable
                onPress={() => {
                  void handleConfirmSignOut();
                }}
                disabled={isSigningOut}
                accessibilityRole="button"
                accessibilityLabel="Confirm Sign Out"
                style={({ pressed }) => [
                  styles.confirmButton,
                  isSigningOut && styles.confirmButtonDisabled,
                  pressed && !isSigningOut && styles.confirmButtonPressed,
                ]}>
                {isSigningOut ? (
                  <ActivityIndicator size="small" color={Colors.light.surface} />
                ) : (
                  <Text style={styles.confirmButtonText}>Sign Out</Text>
                )}
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: Colors.light.background,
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
  header: {
    paddingTop: Spacing.three,
  },
  brand: {
    fontSize: 11.5,
    fontWeight: '600',
    letterSpacing: 0.5,
    textTransform: 'uppercase',
    color: Colors.light.primary,
  },
  title: {
    ...Typography.pageTitle,
    color: Colors.light.text,
  },
  signOutCard: {
    backgroundColor: Colors.light.surface,
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: Colors.light.outline,
    overflow: 'hidden',
  },
  signOutRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two + 4,
    minHeight: 58,
    paddingHorizontal: Spacing.three,
    paddingVertical: 12,
  },
  signOutRowPressed: {
    backgroundColor: Colors.light.expenseMuted,
  },
  signOutIconWrap: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: Colors.light.expenseMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  signOutTextBlock: {
    flex: 1,
    gap: 2,
  },
  signOutTitle: {
    fontSize: 15,
    fontWeight: '600',
    color: Colors.light.expenseText,
  },
  signOutSubtitle: {
    fontSize: 12.5,
    lineHeight: 16,
    color: Colors.light.textMuted,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: Colors.light.scrim,
    alignItems: 'center',
    justifyContent: 'center',
    padding: Spacing.four,
  },
  modalScrimPress: {
    ...StyleSheet.absoluteFillObject,
  },
  modalCard: {
    width: '100%',
    maxWidth: 360,
    backgroundColor: Colors.light.surface,
    borderRadius: Radius.modal,
    padding: Spacing.four,
    gap: Spacing.two + 4,
    borderWidth: 1,
    borderColor: Colors.light.outline,
    ...Platform.select({
      ios: {
        shadowColor: Colors.light.shadow,
        shadowOffset: { width: 0, height: 10 },
        shadowOpacity: 0.14,
        shadowRadius: 20,
      },
      android: {
        elevation: 8,
      },
    }),
  },
  modalTitle: {
    fontSize: 18,
    lineHeight: 24,
    fontWeight: '600',
    color: Colors.light.text,
  },
  modalMessage: {
    fontSize: 14,
    lineHeight: 20,
    color: Colors.light.textSecondary,
  },
  modalActions: {
    flexDirection: 'row',
    gap: Spacing.two + 4,
    marginTop: Spacing.two,
  },
  cancelButton: {
    flex: 1,
    minHeight: 46,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.light.outline,
    backgroundColor: Colors.light.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelButtonPressed: {
    backgroundColor: Colors.light.background,
  },
  cancelButtonText: {
    fontSize: 15,
    fontWeight: '600',
    color: Colors.light.text,
  },
  confirmButton: {
    flex: 1,
    minHeight: 46,
    borderRadius: Radius.md,
    backgroundColor: Colors.light.expenseText,
    alignItems: 'center',
    justifyContent: 'center',
  },
  confirmButtonDisabled: {
    opacity: 0.72,
  },
  confirmButtonPressed: {
    backgroundColor: Colors.light.expense,
  },
  confirmButtonText: {
    fontSize: 15,
    fontWeight: '600',
    color: Colors.light.surface,
  },
});
