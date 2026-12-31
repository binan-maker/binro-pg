import { Stack } from 'expo-router';

import { BrandedBackground } from '@/constants/theme';

export default function StaffLayout() {
  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: BrandedBackground.baseColor },
        animation: 'slide_from_right',
      }}
    />
  );
}
