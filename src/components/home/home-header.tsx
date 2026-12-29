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
  const greetingText = safeFirstName ? `Welcome, ${safeFirstName} 🙏` : 'Welcome 🙏';
  const greetingLabel = safeFirstName
    ? `Welcome, ${safeFirstName}. Open Settings`
    : 'Welcome. Open Settings';

  return (
    <View style={styles.container}>
      <View style={styles.leftArea}>
        <Pressable
          onPress={onPressProfile}
          accessibilityRole="button"
          accessibilityLabel="Open Settings"
          style={({ pressed }) => [styles.avatarButton, pressed && styles.pressed]}>
          <User size={22} color={Colors.light.primary} strokeWidth={2} />
        </Pressable>

        <View style={styles.metaColumn}>
          <Pressable
            onPress={onPressProfile}
            accessibilityRole="button"
            accessibilityLabel={greetingLabel}
            style={({ pressed }) => [styles.greetingHit, pressed && styles.pressed]}>
            <Text style={styles.welcomeText} numberOfLines={1}>
              {greetingText}
            </Text>
          </Pressable>
          {propertySelector}
        </View>
      </View>

      <View style={styles.actionsRow}>
        <Pressable
          onPress={onPressWhatsAppSupport}
          accessibilityRole="button"
          accessibilityLabel="Contact BinRo PG Support on WhatsApp"
          style={({ pressed }) => [styles.supportButton, pressed && styles.pressed]}>
          <WhatsAppLogo size={20} />
          <Text style={styles.supportText} numberOfLines={1}>
            Support
          </Text>
        </Pressable>

        <Pressable
          onPress={onPressNotifications}
          accessibilityRole="button"
          accessibilityLabel="Notifications"
          style={({ pressed }) => [styles.iconButton, pressed && styles.pressed]}>
          <Bell size={20} color={Colors.light.primary} strokeWidth={1.9} />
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
    gap: Spacing.two,
    paddingTop: Spacing.two + 2,
  },
  leftArea: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  avatarButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: Colors.light.surface,
    borderWidth: 1,
    borderColor: '#C5DCDF',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  metaColumn: {
    flex: 1,
    minWidth: 0,
    justifyContent: 'center',
  },
  greetingHit: {
    alignSelf: 'flex-start',
  },
  welcomeText: {
    fontSize: 16,
    lineHeight: 20,
    fontWeight: '700',
    color: Colors.light.primary,
  },
  actionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexShrink: 0,
  },
  supportButton: {
    minHeight: 44,
    minWidth: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 12,
    borderRadius: 22,
    backgroundColor: Colors.light.surface,
    borderWidth: 1,
    borderColor: '#C5DCDF',
  },
  supportText: {
    fontSize: 13.5,
    lineHeight: 18,
    fontWeight: '700',
    color: Colors.light.primary,
  },
  iconButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: Colors.light.surface,
    borderWidth: 1,
    borderColor: '#C5DCDF',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  pressed: {
    opacity: 0.72,
  },
});
