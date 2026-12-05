import Stack from 'expo-router/stack';

export default function InviteLayout() {
  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Screen name="index" />
      <Stack.Screen name="[token]" />
    </Stack>
  );
}
