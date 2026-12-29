import { Bell, User } from 'lucide-react-native';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { WhatsAppLogo } from '@/components/home/whatsapp-logo';
import { Colors, Spacing } from '@/constants/theme';

type HomeHeaderProps = {
  firstName?: string | null;
  propertySelector?: ReactNode;
  onPressProfile: () => void;
  onPressWhatsAppSupport: () => void;
  onPressNotifications: () => void;
};

export function HomeHeader({
  firstName,
  propertySelector,
  onPressProfile,
  onPressWhatsAppSupport,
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
          <User size={19} color={Colors.light.primary} strokeWidth={1.8} />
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

      <View style={styles.actionsRow}>
        <Pressable
          onPress={onPressWhatsAppSupport}
          hitSlop={4}
          accessibilityRole="button"
          accessibilityLabel="Contact BinRo PG Support on WhatsApp"
          style={({ pressed }) => [styles.supportButton, pressed && styles.pressed]}>
          <WhatsAppLogo size={16} />
          <Text style={styles.supportText} numberOfLines={1}>
            Support
          </Text>
        </Pressable>

        <Pressable
          onPress={onPressNotifications}
          hitSlop={4}
          accessibilityRole="button"
          accessibilityLabel="Notifications"
          style={({ pressed }) => [styles.iconButton, pressed && styles.pressed]}>
          <Bell size={18} color={Colors.light.primary} strokeWidth={1.75} />
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingTop: Spacing.two,
  },
  leftArea: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
  },
  avatarButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: Colors.light.surface,
    borderWidth: 1,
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
    fontSize: 16.5,
    lineHeight: 22,
    fontWeight: '400',
    color: Colors.light.textSecondary,
  },
  welcomeName: {
    fontWeight: '600',
    color: Colors.light.text,
  },
  actionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    flexShrink: 0,
  },
  supportButton: {
    minHeight: 40,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 11,
    borderRadius: 20,
    backgroundColor: Colors.light.surface,
    borderWidth: 1,
    borderColor: Colors.light.primaryBorder,
  },
  supportText: {
    fontSize: 13.5,
    lineHeight: 18,
    fontWeight: '500',
    color: Colors.light.primary,
  },
  iconButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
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
