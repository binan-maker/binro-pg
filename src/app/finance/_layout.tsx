import { Stack } from 'expo-router';

import { BrandedBackground } from '@/constants/theme';

export default function FinanceLayout() {
  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: BrandedBackground.baseColor },
      }}>
      <Stack.Screen
        name="select-tenant"
        options={{ animation: 'slide_from_right' }}
      />
    </Stack>
  );
}
