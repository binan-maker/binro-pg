import { DoorOpen } from 'lucide-react-native';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Colors, Spacing } from '@/constants/theme';
import type { RoomListItem, RoomOccupancyStatus, RoomTab } from '@/types/property';

const STATUS_META: Record<
  RoomOccupancyStatus,
  { label: string; color: string; bg: string; barColor: string }
> = {
  vacant: {
    label: 'Vacant',
    color: Colors.light.primary,
    bg: Colors.light.primaryMuted,
    barColor: Colors.light.border,
  },
  occupied: {
    label: 'Occupied',
    color: Colors.light.textSecondary,
    bg: Colors.light.backgroundElement,
    barColor: Colors.light.primary,
  },
  full: {
    label: 'Full',
    color: Colors.light.due,
    bg: Colors.light.dueMuted,
    barColor: Colors.light.due,
  },
};

type RoomListProps = {
  items: readonly RoomListItem[];
  activeTab: RoomTab;
  selectedPropertyLabel: string;
  onPressRoom: (room: RoomListItem) => void;
};

export function RoomList({
  items,
  activeTab,
  selectedPropertyLabel,
  onPressRoom,
}: RoomListProps) {
  const headingLabel =
    activeTab === 'all'
      ? 'Rooms'
      : activeTab === 'vacant'
        ? 'Vacant Rooms'
        : 'Occupied Rooms';

  const emptyCopy =
    activeTab === 'all'
      ? {
          title: 'No rooms available',
          message: `There are no recorded rooms for ${selectedPropertyLabel}.`,
        }
      : activeTab === 'vacant'
        ? {
            title: 'No vacant rooms',
            message: `There are no completely vacant rooms for ${selectedPropertyLabel}.`,
          }
        : {
            title: 'No occupied rooms',
            message: `There are no rooms with current occupants for ${selectedPropertyLabel}.`,
          };

  return (
    <View style={styles.section}>
      <View style={styles.headerRow}>
        <Text style={styles.heading}>{headingLabel}</Text>
        <View style={styles.countBadge}>
          <Text style={styles.countText}>{items.length}</Text>
        </View>
      </View>

      {items.length > 0 ? (
        <View style={styles.list}>
          {items.map((room) => {
            const meta = STATUS_META[room.status];
            const ratio =
              room.totalBeds > 0
                ? Math.min(1, Math.max(0, room.occupiedBeds / room.totalBeds))
                : 0;

            return (
              <Pressable
                key={room.id}
                onPress={() => onPressRoom(room)}
                accessibilityRole="button"
                accessibilityLabel={`Room ${room.roomNumber}, ${room.floor}, ${room.propertyName}, ${room.occupiedBeds} of ${room.totalBeds} beds occupied, ${meta.label}`}
                style={({ pressed }) => [styles.card, pressed && styles.cardPressed]}>
                <View style={styles.cardTop}>
                  <View style={[styles.iconWrap, { backgroundColor: meta.bg }]}>
                    <DoorOpen size={20} color={meta.color} strokeWidth={2} />
                  </View>

                  <View style={styles.infoWrap}>
                    <Text style={styles.roomTitle} numberOfLines={1}>
                      Room {room.roomNumber}
                    </Text>
                    <Text style={styles.roomMeta} numberOfLines={1}>
                      {room.floor} · {room.propertyName}
                    </Text>
                  </View>

                  <View style={[styles.statusBadge, { backgroundColor: meta.bg }]}>
                    <Text style={[styles.statusText, { color: meta.color }]} numberOfLines={1}>
                      {meta.label}
                    </Text>
                  </View>
                </View>

                <View style={styles.occupancyWrap}>
                  <View style={styles.occupancyLabelRow}>
                    <Text style={styles.occupancyLabel}>Occupancy</Text>
                    <Text style={styles.occupancyValue}>
                      {room.occupiedBeds} / {room.totalBeds}{' '}
                      {room.totalBeds === 1 ? 'bed' : 'beds'}
                    </Text>
                  </View>
                  <View style={styles.progressTrack}>
                    <View
                      style={[
                        styles.progressFill,
                        {
                          width: `${Math.round(ratio * 100)}%`,
                          backgroundColor: meta.barColor,
                        },
                      ]}
                    />
                  </View>
                </View>
              </Pressable>
            );
          })}
        </View>
      ) : (
        <View style={styles.emptyCard}>
          <View style={styles.emptyIconWrap}>
            <DoorOpen size={22} color={Colors.light.primary} strokeWidth={1.9} />
          </View>
          <Text style={styles.emptyTitle}>{emptyCopy.title}</Text>
          <Text style={styles.emptyMessage}>{emptyCopy.message}</Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    gap: Spacing.two + 2,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  heading: {
    fontSize: 17,
    lineHeight: 22,
    fontWeight: '700',
    color: Colors.light.text,
  },
  countBadge: {
    minWidth: 28,
    height: 24,
    paddingHorizontal: 8,
    borderRadius: 12,
    backgroundColor: Colors.light.backgroundElement,
    alignItems: 'center',
    justifyContent: 'center',
  },
  countText: {
    fontSize: 12,
    fontWeight: '700',
    color: Colors.light.textSecondary,
    fontVariant: ['tabular-nums'],
  },
  list: {
    gap: Spacing.two + 2,
  },
  card: {
    backgroundColor: Colors.light.surface,
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: Colors.light.border,
    padding: Spacing.three,
    gap: 12,
  },
  cardPressed: {
    opacity: 0.78,
  },
  cardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two + 2,
  },
  iconWrap: {
    width: 42,
    height: 42,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  infoWrap: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  roomTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: Colors.light.text,
  },
  roomMeta: {
    fontSize: 12,
    color: Colors.light.textSecondary,
  },
  statusBadge: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 10,
  },
  statusText: {
    fontSize: 11,
    fontWeight: '600',
  },
  occupancyWrap: {
    gap: 6,
  },
  occupancyLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  occupancyLabel: {
    fontSize: 12,
    color: Colors.light.textSecondary,
  },
  occupancyValue: {
    fontSize: 12,
    fontWeight: '600',
    color: Colors.light.text,
    fontVariant: ['tabular-nums'],
  },
  progressTrack: {
    height: 6,
    borderRadius: 3,
    backgroundColor: Colors.light.backgroundElement,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: 3,
  },
  emptyCard: {
    backgroundColor: Colors.light.surface,
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: Colors.light.border,
    paddingHorizontal: Spacing.four,
    paddingVertical: Spacing.four,
    alignItems: 'center',
    gap: Spacing.two,
  },
  emptyIconWrap: {
    width: 44,
    height: 44,
    borderRadius: 14,
    backgroundColor: Colors.light.primaryMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyTitle: {
    fontSize: 15,
    fontWeight: '600',
    color: Colors.light.text,
    textAlign: 'center',
  },
  emptyMessage: {
    fontSize: 13,
    lineHeight: 19,
    color: Colors.light.textSecondary,
    textAlign: 'center',
  },
});
