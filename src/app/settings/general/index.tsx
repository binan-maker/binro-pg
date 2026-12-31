import { useRouter } from 'expo-router';
import {
  FileText,
  Info,
  LifeBuoy,
  Mail,
  Shield,
  SlidersHorizontal,
} from 'lucide-react-native';
import { ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { FinanceFormScreenHeader } from '@/components/finance/finance-form-screen-header';
import {
  SettingsMenuList,
  type SettingsMenuItem,
} from '@/components/settings/settings-menu-list';
import { BrandedScreenBackground } from '@/components/ui/branded-screen-background';
import { BrandedBackground, MaxContentWidth, Spacing } from '@/constants/theme';
import { useOwnerProfileSettings } from '@/hooks/use-owner-profile-settings';

export default function GeneralSettingsScreen() {
  const router = useRouter();
  const { tickets } = useOwnerProfileSettings();
  const activeCount = tickets.filter(
    (t) => t.status === 'submitted' || t.status === 'in_review'
  ).length;

  const items: readonly SettingsMenuItem[] = [
    {
      id: 'help-and-support',
      title: 'Help & Support',
      subtitle: 'FAQs, support assistant and tickets',
      badge: activeCount > 0 ? `${activeCount} open` : undefined,
      icon: LifeBuoy,
      onPress: () => router.push('/settings/support'),
    },
    {
      id: 'app-preferences',
      title: 'App Preferences',
      subtitle: 'Reminders, display and confirmation controls',
      icon: SlidersHorizontal,
      onPress: () => router.push('/settings/general/preferences'),
    },
    {
      id: 'about-us',
      title: 'About Us',
      subtitle: 'Learn about BinRo PG',
      icon: Info,
      onPress: () => router.push('/settings/general/about-us'),
    },
    {
      id: 'contact-us',
      title: 'Contact Us',
      subtitle: 'Call, WhatsApp or message BinRo Support',
      icon: Mail,
      onPress: () => router.push('/settings/general/contact-us'),
    },
    {
      id: 'privacy-policy',
      title: 'Privacy Policy',
      subtitle: 'How BinRo PG handles your data',
      icon: Shield,
      onPress: () => router.push('/settings/general/privacy-policy'),
    },
    {
      id: 'terms-and-conditions',
      title: 'Terms & Conditions',
      subtitle: 'Rules and terms of using BinRo PG',
      icon: FileText,
      onPress: () => router.push('/settings/general/terms-and-conditions'),
    },
  ];

  return (
    <SafeAreaView edges={['top', 'left', 'right', 'bottom']} style={styles.safeArea}>
      <BrandedScreenBackground gradientId="generalSettingsBgGrad" fadeHeight={220} />
      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}>
        <View style={styles.inner}>
          <FinanceFormScreenHeader
            title="General Settings"
            onBack={() => router.back()}
          />

          <SettingsMenuList items={items} variant="cards" />
        </View>
      </ScrollView>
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
    gap: Spacing.two,
  },
});
