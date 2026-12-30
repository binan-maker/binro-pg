import { Bell, User } from 'lucide-react-native';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Colors, Spacing } from '@/constants/theme';

type HomeHeaderProps = {
  firstName?: string | null;
  propertySelector?: ReactNode;
  onPressProfile: () => void;
  onPressNotifications: () => void;
};

export function HomeHeader({
  firstName,
  propertySelector,
  onPressProfile,
  onPressNotifications,
}: HomeHeaderProps) {
  const safeFirstName = firstName?.trim() || null;
  const greetingLabel = safeFirstName
    ? `Welcome, ${safeFirstName}. Open Settings`
    : 'Welcome. Open Settings';

  return (
    <View style={styles.container}>
      <View style={styles.leftArea}>
        <Pressable
          onPress={onPressProfile}
          hitSlop={4}
          accessibilityRole="button"
          accessibilityLabel="Open Settings"
          style={({ pressed }) => [styles.avatarButton, pressed && styles.pressed]}>
          <User size={24} color={Colors.light.primary} strokeWidth={2} />
        </Pressable>

        <View style={styles.metaColumn}>
          <Pressable
            onPress={onPressProfile}
            accessibilityRole="button"
            accessibilityLabel={greetingLabel}
            style={({ pressed }) => [styles.greetingHit, pressed && styles.pressed]}>
            <Text style={styles.welcomeText} numberOfLines={1} ellipsizeMode="tail">
              {safeFirstName ? (
                <>
                  Welcome, <Text style={styles.welcomeName}>{safeFirstName}</Text> 👋
                </>
              ) : (
                'Welcome 👋'
              )}
            </Text>
          </Pressable>
          {propertySelector}
        </View>
      </View>

      <Pressable
        onPress={onPressNotifications}
        hitSlop={4}
        accessibilityRole="button"
        accessibilityLabel="Notifications"
        style={({ pressed }) => [styles.iconButton, pressed && styles.pressed]}>
        <Bell size={19} color={Colors.light.primary} strokeWidth={1.85} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingTop: Spacing.two + 2,
  },
  leftArea: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 13,
  },
  avatarButton: {
    width: 54,
    height: 50,
    borderRadius: 27,
    backgroundColor: Colors.light.surface,
    borderWidth: 1.5,
    borderColor: Colors.light.primaryBorder,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  metaColumn: {
    flex: 1,
    minWidth: 0,
    justifyContent: 'center',
    gap: 2,
  },
  greetingHit: {
    alignSelf: 'flex-start',
    maxWidth: '100%',
  },
  welcomeText: {
    fontSize: 17,
    lineHeight: 24,
    fontWeight: '700',
    color: Colors.light.primary,
  },
  welcomeName: {
    fontWeight: '700',
    color: Colors.light.primary,
  },
  iconButton: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: Colors.light.surface,
    borderWidth: 1,
    borderColor: Colors.light.primaryBorder,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  pressed: {
    opacity: 0.72,
  },
});
