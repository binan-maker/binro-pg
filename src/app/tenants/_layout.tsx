import { Stack } from 'expo-router';

import { BrandedBackground } from '@/constants/theme';

export default function TenantsLayout() {
  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: BrandedBackground.baseColor },
      }}
    />
  );
}
