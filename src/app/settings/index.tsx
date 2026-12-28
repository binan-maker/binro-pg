import { useRouter } from 'expo-router';
import {
  Briefcase,
  FileSignature,
  ScrollText,
  Settings,
  ShieldCheck,
  UserRoundPen,
  Wallet,
} from 'lucide-react-native';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import {
  SettingsMenuList,
  type SettingsMenuItem,
} from '@/components/settings/settings-menu-list';
import { Colors, MaxContentWidth, Spacing } from '@/constants/theme';

export default function SettingsScreen() {
  const router = useRouter();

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
        </View>
      </ScrollView>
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
    fontSize: 11,
    fontWeight: '600',
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    color: Colors.light.primary,
  },
  title: {
    fontSize: 26,
    lineHeight: 32,
    fontWeight: '700',
    letterSpacing: -0.3,
    color: Colors.light.text,
  },
});
