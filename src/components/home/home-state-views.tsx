import { AlertTriangle, Building2, Plus, RefreshCw } from 'lucide-react-native';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';

import { Colors, Spacing } from '@/constants/theme';

export function HomeLoadingState() {
  return (
    <View style={styles.container}>
      <ActivityIndicator size="large" color={Colors.light.primary} />
      <Text style={styles.title}>Loading Home overview...</Text>
    </View>
  );
}

export function HomeErrorState({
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
      <Text style={styles.title}>Unable to load Home data</Text>
      <Text style={styles.subtitle}>{message}</Text>
      <Pressable
        onPress={onRetry}
        accessibilityRole="button"
        accessibilityLabel="Retry loading Home data"
        style={({ pressed }) => [styles.retryButton, pressed && styles.pressed]}>
        <RefreshCw size={16} color={Colors.light.surface} strokeWidth={2} />
        <Text style={styles.retryText}>Retry</Text>
      </Pressable>
    </View>
  );
}

export function FirstPropertyEmptyState({
  onAddProperty,
}: {
  onAddProperty: () => void;
}) {
  const { width, height } = useWindowDimensions();
  const isCompact = width < 360 || height < 680;

  return (
    <View style={[styles.emptyRoot, isCompact && styles.emptyRootCompact]}>
      <View style={[styles.emptyIconWrap, isCompact && styles.emptyIconWrapCompact]}>
        <Building2
          size={isCompact ? 26 : 28}
          color={Colors.light.primary}
          strokeWidth={1.75}
        />
      </View>

      <Text style={[styles.emptyTitle, isCompact && styles.emptyTitleCompact]}>
        No properties added yet
      </Text>

      <Text style={[styles.emptyDescription, isCompact && styles.emptyDescriptionCompact]}>
        Add your first PG or hostel to start managing rooms, tenants and finances.
      </Text>

      <Pressable
        onPress={onAddProperty}
        accessibilityRole="button"
        accessibilityLabel="Add Your First Property"
        style={({ pressed }) => [
          styles.emptyButton,
          isCompact && styles.emptyButtonCompact,
          pressed && styles.pressed,
        ]}>
        <Plus size={18} color={Colors.light.surface} strokeWidth={2.2} />
        <Text style={styles.emptyButtonText} numberOfLines={1} adjustsFontSizeToFit>
          Add Your First Property
        </Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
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
    fontSize: 15,
    fontWeight: '600',
    color: Colors.light.text,
    textAlign: 'center',
  },
  subtitle: {
    fontSize: 13,
    lineHeight: 19,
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
  emptyRoot: {
    flex: 1,
    width: '100%',
    maxWidth: 440,
    alignSelf: 'center',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Spacing.four,
    paddingVertical: Spacing.four,
  },
  emptyRootCompact: {
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.three,
  },
  emptyIconWrap: {
    width: 60,
    height: 60,
    borderRadius: 16,
    backgroundColor: Colors.light.primaryMuted,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: Colors.light.primaryBorder,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: Spacing.three,
  },
  emptyIconWrapCompact: {
    width: 52,
    height: 52,
    borderRadius: 14,
    marginBottom: 12,
  },
  emptyTitle: {
    fontSize: 19,
    lineHeight: 25,
    fontWeight: '600',
    color: Colors.light.text,
    textAlign: 'center',
    marginBottom: Spacing.two,
  },
  emptyTitleCompact: {
    fontSize: 18,
    lineHeight: 23,
  },
  emptyDescription: {
    fontSize: 14,
    lineHeight: 21,
    fontWeight: '400',
    color: Colors.light.textSecondary,
    textAlign: 'center',
    maxWidth: 320,
    marginBottom: Spacing.four,
  },
  emptyDescriptionCompact: {
    fontSize: 13.5,
    lineHeight: 20,
    marginBottom: 20,
  },
  emptyButton: {
    width: '100%',
    minHeight: 50,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.two,
    backgroundColor: Colors.light.primary,
    paddingHorizontal: Spacing.four,
    paddingVertical: 13,
    borderRadius: 14,
  },
  emptyButtonCompact: {
    minHeight: 46,
    paddingVertical: 11,
  },
  emptyButtonText: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '600',
    color: Colors.light.surface,
  },
  pressed: {
    opacity: 0.72,
  },
});
