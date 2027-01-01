import { Stack } from 'expo-router';

import { BrandedBackground } from '@/constants/theme';

export default function SettingsLayout() {
  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: BrandedBackground.baseColor },
      }}>
      <Stack.Screen name="index" />
      <Stack.Screen name="edit-profile" />
      <Stack.Screen name="business-profile" />
      <Stack.Screen name="security-and-activity" />
      <Stack.Screen name="launch-metrics" />
      <Stack.Screen name="account-data-removal" />
      <Stack.Screen name="general/index" />
      <Stack.Screen name="general/preferences" />
      <Stack.Screen name="general/about-us" />
      <Stack.Screen name="general/contact-us" />
      <Stack.Screen name="general/privacy-policy" />
      <Stack.Screen name="general/terms-and-conditions" />
      <Stack.Screen name="general/help" />
      <Stack.Screen name="general/help-and-support" />
      <Stack.Screen name="support/index" />
      <Stack.Screen name="support/create-ticket" />
      <Stack.Screen name="support/[ticketId]" />
      <Stack.Screen name="support/faqs" />
      <Stack.Screen name="support/assistant" />
    </Stack>
  );
}
