import { Image } from 'expo-image';
import { Bell, User } from 'lucide-react-native';
import { useEffect, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Colors, Spacing } from '@/constants/theme';

export const HEADER_SUBTLE_BLUE_BG = 'rgba(234, 242, 255, 0.88)';

type HomeHeaderProps = {
  firstName?: string | null;
  avatarUri?: string | null;
  propertySelector?: ReactNode;
  onPressProfile: () => void;
  onPressNotifications: () => void;
  onDarkHeader?: boolean;
};

export function HomeHeader({
  firstName,
  avatarUri,
  propertySelector,
  onPressProfile,
  onPressNotifications,
  onDarkHeader = false,
}: HomeHeaderProps) {
  const safeFirstName = firstName?.trim() || null;
  const safeAvatarUri = avatarUri?.trim() || null;
  const [failedAvatarUri, setFailedAvatarUri] = useState<string | null>(null);

  useEffect(() => {
    setFailedAvatarUri(null);
  }, [safeAvatarUri]);

  const showProfileImage = Boolean(safeAvatarUri && failedAvatarUri !== safeAvatarUri);
  const greetingLabel = safeFirstName
    ? `${safeFirstName}. Open Settings`
    : 'Open Settings';

  return (
    <View style={styles.container}>
      <View style={styles.leftArea}>
        <Pressable
          onPress={onPressProfile}
          hitSlop={4}
          accessibilityRole="button"
          accessibilityLabel="Open Settings"
          style={({ pressed }) => [
            styles.avatarButton,
            showProfileImage ? styles.avatarButtonWithImage : styles.headerIconTint,
            pressed && styles.pressed,
          ]}>
          {showProfileImage && safeAvatarUri ? (
            <Image
              source={{ uri: safeAvatarUri }}
              contentFit="cover"
              onError={() => setFailedAvatarUri(safeAvatarUri)}
              style={styles.avatarImage}
            />
          ) : (
            <User size={24} color={Colors.light.primary} strokeWidth={2} />
          )}
        </Pressable>

        <View style={styles.metaColumn}>
          <Pressable
            onPress={onPressProfile}
            accessibilityRole="button"
            accessibilityLabel={greetingLabel}
            style={({ pressed }) => [styles.greetingHit, pressed && styles.pressed]}>
            <Text
              style={[styles.welcomeText, onDarkHeader && styles.welcomeTextLight]}
              numberOfLines={1}
              ellipsizeMode="tail">
              {safeFirstName ? (
                <>
                  <Text style={[styles.welcomeName, onDarkHeader && styles.welcomeNameLight]}>
                    {safeFirstName}
                  </Text>{' '}
                  👋
                </>
              ) : (
                '👋'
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
        style={({ pressed }) => [
          styles.iconButton,
          styles.headerIconTint,
          pressed && styles.pressed,
        ]}>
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
    gap: 12,
    paddingTop: Spacing.two + 2,
  },
  leftArea: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
  },
  avatarButton: {
    width: 54,
    height: 50,
    borderRadius: 27,
    borderWidth: 1.5,
    borderColor: Colors.light.primaryBorder,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  avatarButtonWithImage: {
    backgroundColor: Colors.light.surface,
    overflow: 'hidden',
  },
  avatarImage: {
    width: '100%',
    height: '100%',
  },
  headerIconTint: {
    backgroundColor: HEADER_SUBTLE_BLUE_BG,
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
    fontSize: 15.5,
    lineHeight: 21,
    fontWeight: '600',
    color: Colors.light.primaryAccent,
  },
  welcomeTextLight: {
    color: '#FFFFFF',
  },
  welcomeName: {
    fontWeight: '600',
    color: Colors.light.primaryAccent,
  },
  welcomeNameLight: {
    color: '#FFFFFF',
  },
  iconButton: {
    width: 42,
    height: 42,
    borderRadius: 21,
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
