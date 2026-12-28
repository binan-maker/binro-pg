import { useRouter } from 'expo-router';
import {
  FileText,
  HelpCircle,
  Info,
  LifeBuoy,
  Mail,
  Shield,
} from 'lucide-react-native';
import { ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { FinanceFormScreenHeader } from '@/components/finance/finance-form-screen-header';
import {
  SettingsMenuList,
  type SettingsMenuItem,
} from '@/components/settings/settings-menu-list';
import { Colors, MaxContentWidth, Spacing } from '@/constants/theme';

export default function GeneralSettingsScreen() {
  const router = useRouter();

  const items: readonly SettingsMenuItem[] = [
    {
      id: 'help',
      title: 'Help',
      icon: HelpCircle,
      onPress: () => router.push('/settings/general/help'),
    },
    {
      id: 'about-us',
      title: 'About Us',
      icon: Info,
      onPress: () => router.push('/settings/general/about-us'),
    },
    {
      id: 'contact-us',
      title: 'Contact Us',
      icon: Mail,
      onPress: () => router.push('/settings/general/contact-us'),
    },
    {
      id: 'privacy-policy',
      title: 'Privacy Policy',
      icon: Shield,
      onPress: () => router.push('/settings/general/privacy-policy'),
    },
    {
      id: 'help-and-support',
      title: 'Help and Support',
      icon: LifeBuoy,
      onPress: () => router.push('/settings/general/help-and-support'),
    },
    {
      id: 'terms-and-conditions',
      title: 'Terms and Conditions',
      icon: FileText,
      onPress: () => router.push('/settings/general/terms-and-conditions'),
    },
  ];

  return (
    <SafeAreaView edges={['top', 'left', 'right', 'bottom']} style={styles.safeArea}>
      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}>
        <View style={styles.inner}>
          <FinanceFormScreenHeader
            title="General Settings"
            onBack={() => router.back()}
          />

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
    gap: Spacing.two,
  },
});
