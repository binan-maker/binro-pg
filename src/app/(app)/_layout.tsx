import Stack from 'expo-router/stack';

export default function AppGroupLayout() {
  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Screen name="(tabs)" />
      <Stack.Screen name="reports/index" />
      <Stack.Screen name="staff/index" />
      <Stack.Screen name="settings/index" />
      <Stack.Screen name="rent-preview/index" />
    </Stack>
  );
}
