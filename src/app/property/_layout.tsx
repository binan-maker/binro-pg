import { Stack } from 'expo-router';

import { BrandedBackground } from '@/constants/theme';

export default function PropertyLayout() {
  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: BrandedBackground.baseColor },
      }}
    />
  );
}
