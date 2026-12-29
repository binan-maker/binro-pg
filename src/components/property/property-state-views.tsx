import { AlertTriangle, DoorOpen, RefreshCw } from 'lucide-react-native';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { Colors, Spacing } from '@/constants/theme';

export function PropertyEmptyRoomsState() {
  return (
    <View
      style={styles.emptyRoomsContainer}
      accessibilityRole="text"
      accessibilityLabel="No rooms added yet. Add your first room to start adding tenants and tracking beds.">
      <DoorOpen
        size={38}
        color={Colors.light.primary}
        strokeWidth={1.6}
        style={styles.emptyRoomsIcon}
      />
      <Text style={styles.emptyRoomsTitle}>No rooms added yet</Text>
      <Text style={styles.emptyRoomsDescription}>
        Add your first room to start adding tenants and tracking beds.
      </Text>
    </View>
  );
}

export function PropertyLoadingState() {
  return (
    <View style={styles.container}>
      <ActivityIndicator size="large" color={Colors.light.primary} />
      <Text style={styles.title}>Loading rooms...</Text>
    </View>
  );
}

export function PropertyErrorState({
  message,
  onRetry,
}: {
  message: string;
  onRetry: () => void;
}) {
  return (
    <View style={styles.container}>
      <View style={styles.iconWrap}>
        <AlertTriangle size={24} color={Colors.light.expense} strokeWidth={2} />
      </View>
      <Text style={styles.title}>Unable to load room data</Text>
      <Text style={styles.subtitle}>{message}</Text>
      <Pressable
        onPress={onRetry}
        accessibilityRole="button"
        accessibilityLabel="Retry loading room data"
        style={({ pressed }) => [styles.retryButton, pressed && styles.pressed]}>
        <RefreshCw size={16} color={Colors.light.surface} strokeWidth={2} />
        <Text style={styles.retryText}>Retry</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  emptyRoomsContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Spacing.four,
    paddingVertical: Spacing.six,
  },
  emptyRoomsIcon: {
    marginBottom: Spacing.three,
  },
  emptyRoomsTitle: {
    fontSize: 19,
    lineHeight: 26,
    fontWeight: '600',
    letterSpacing: -0.2,
    color: Colors.light.text,
    textAlign: 'center',
    marginBottom: Spacing.two,
  },
  emptyRoomsDescription: {
    maxWidth: 280,
    fontSize: 14,
    lineHeight: 21,
    fontWeight: '400',
    color: Colors.light.textSecondary,
    textAlign: 'center',
  },
  container: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.light.surface,
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: Colors.light.border,
    paddingHorizontal: Spacing.four,
    paddingVertical: Spacing.five,
    gap: Spacing.two,
  },
  iconWrap: {
    width: 48,
    height: 48,
    borderRadius: 14,
    backgroundColor: Colors.light.expenseMuted,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 2,
  },
  title: {
    fontSize: 16,
    lineHeight: 22,
    fontWeight: '600',
    color: Colors.light.text,
    textAlign: 'center',
  },
  subtitle: {
    fontSize: 13.5,
    lineHeight: 19.5,
    color: Colors.light.textSecondary,
    textAlign: 'center',
  },
  retryButton: {
    marginTop: Spacing.two,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    backgroundColor: Colors.light.primary,
    paddingHorizontal: Spacing.four,
    paddingVertical: 10,
    borderRadius: 12,
  },
  retryText: {
    fontSize: 14,
    fontWeight: '600',
    color: Colors.light.surface,
  },
  pressed: {
    opacity: 0.72,
  },
});
