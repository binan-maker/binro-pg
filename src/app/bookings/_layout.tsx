import { Stack } from 'expo-router';

import { BrandedBackground } from '@/constants/theme';

export default function BookingsLayout() {
  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: BrandedBackground.baseColor },
      }}>
      <Stack.Screen name="new" />
      <Stack.Screen name="[bookingId]" />
      <Stack.Screen name="history" />
    </Stack>
  );
}
