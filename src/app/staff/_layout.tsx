import { Stack } from 'expo-router';

import { Colors } from '@/constants/theme';

export default function StaffLayout() {
  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: Colors.light.surface },
        animation: 'slide_from_right',
      }}
    />
  );
}
