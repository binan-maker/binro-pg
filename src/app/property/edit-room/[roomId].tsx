import { useLocalSearchParams, useRouter } from 'expo-router';
import { DoorOpen } from 'lucide-react-native';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { RoomFormView } from '@/components/property/room-form-view';
import { BrandedScreenBackground } from '@/components/ui/branded-screen-background';
import { BrandedBackground, Colors, Spacing } from '@/constants/theme';
import { usePropertySelection } from '@/context/property-context';
import { MOCK_ROOMS } from '@/data/mock-home-data';

const MOCK_ROOM_IDS = new Set(MOCK_ROOMS.map((room) => room.id));

export default function EditRoomScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ roomId?: string }>();
  const roomId = typeof params.roomId === 'string' ? params.roomId : '';
  const { getRoomById } = usePropertySelection();

  const room = roomId && !MOCK_ROOM_IDS.has(roomId) ? getRoomById(roomId) : null;

  if (!room) {
    return (
      <SafeAreaView edges={['top', 'left', 'right', 'bottom']} style={styles.safeArea}>
        <BrandedScreenBackground gradientId="editRoomEmptyBgGrad" />
        <View style={styles.missingWrap}>
          <DoorOpen size={36} color={Colors.light.primary} strokeWidth={1.6} />
          <Text style={styles.missingTitle}>Room not found</Text>
          <Text style={styles.missingText}>
            This room may have been deleted or is no longer available.
          </Text>
          <Pressable
            onPress={() => router.replace('/(tabs)/property')}
            accessibilityRole="button"
            style={({ pressed }) => [styles.backButton, pressed && styles.pressed]}>
            <Text style={styles.backButtonText}>Back to Property</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    );
  }

  return <RoomFormView mode="edit" initialRoom={room} />;
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: BrandedBackground.baseColor,
  },
  missingWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Spacing.four,
    gap: Spacing.two + 2,
  },
  missingTitle: {
    fontSize: 18,
    lineHeight: 24,
    fontWeight: '600',
    color: Colors.light.text,
  },
  missingText: {
    fontSize: 14,
    lineHeight: 20,
    color: Colors.light.textSecondary,
    textAlign: 'center',
    maxWidth: 280,
  },
  backButton: {
    marginTop: Spacing.two,
    minHeight: 46,
    paddingHorizontal: Spacing.four,
    borderRadius: 12,
    backgroundColor: Colors.light.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  backButtonText: {
    fontSize: 14.5,
    fontWeight: '600',
    color: Colors.light.surface,
  },
  pressed: {
    opacity: 0.72,
  },
});
