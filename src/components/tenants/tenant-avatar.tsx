import { Image } from 'expo-image';
import { useEffect, useMemo, useState } from 'react';
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';

import { Colors } from '@/constants/theme';
import { resolveTenantAvatarUri } from '@/lib/tenant-image-storage';
import { getTenantInitials } from '@/utils/tenant-details';

type TenantAvatarProps = {
  name: string;
  avatarUri?: string | null;
  size?: number;
  containerStyle?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
};

/**
 * Single reusable tenant avatar component used across every card, sheet,
 * and screen so every tenant displays one consistent profile image (or
 * initials fallback if no image is stored or the local file is missing).
 */
export function TenantAvatar({
  name,
  avatarUri,
  size = 44,
  containerStyle,
  accessibilityLabel,
}: TenantAvatarProps) {
  const resolvedUri = useMemo(() => resolveTenantAvatarUri(avatarUri), [avatarUri]);
  const [failedUri, setFailedUri] = useState<string | null>(null);

  useEffect(() => {
    setFailedUri(null);
  }, [resolvedUri]);

  const initials = getTenantInitials(name);
  const borderRadius = size / 2;
  const fontSize = Math.max(11, Math.round(size * 0.34));
  const showImage = Boolean(resolvedUri && failedUri !== resolvedUri);

  if (showImage && resolvedUri) {
    return (
      <Image
        source={{ uri: resolvedUri }}
        contentFit="cover"
        cachePolicy="memory-disk"
        onError={() => setFailedUri(resolvedUri)}
        accessibilityLabel={accessibilityLabel ?? `${name} profile photo`}
        style={[
          styles.image,
          { width: size, height: size, borderRadius },
          containerStyle,
        ]}
      />
    );
  }

  return (
    <View
      accessibilityLabel={accessibilityLabel ?? `${name} initials`}
      style={[
        styles.fallback,
        { width: size, height: size, borderRadius },
        containerStyle,
      ]}>
      <Text style={[styles.initials, { fontSize }]}>{initials}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  image: {
    backgroundColor: Colors.light.backgroundElement,
    flexShrink: 0,
  },
  fallback: {
    backgroundColor: Colors.light.primaryMuted,
    borderWidth: 1,
    borderColor: Colors.light.primaryBorder,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  initials: {
    fontWeight: '600',
    color: Colors.light.primary,
  },
});
