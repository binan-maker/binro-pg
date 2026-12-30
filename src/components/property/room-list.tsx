import {
  Banknote,
  BedDouble,
  BedSingle,
  DoorOpen,
  Layers,
  Share2,
} from 'lucide-react-native';
import {
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';

import { Colors, Spacing } from '@/constants/theme';
import { formatInrAmount, getVacantBeds } from '@/lib/room-form';
import type { RoomListItem, RoomOccupancyStatus, RoomTab } from '@/types/property';

const MAX_BED_ICONS = 5;

const STATUS_META: Record<
  RoomOccupancyStatus,
  { label: string; color: string; bg: string }
> = {
  vacant: {
    label: 'Vacant',
    color: Colors.light.successText,
    bg: Colors.light.successMuted,
  },
  occupied: {
    label: 'Occupied',
    color: Colors.light.due,
    bg: Colors.light.dueMuted,
  },
  full: {
    label: 'Full',
    color: Colors.light.expenseText,
    bg: Colors.light.expenseMuted,
  },
};

const BED_INDICATOR_COLORS = {
  available: Colors.light.success,
  occupied: Colors.light.expense,
  moreBg: Colors.light.backgroundElement,
  moreText: Colors.light.textSecondary,
} as const;

type RoomListProps = {
  items: readonly RoomListItem[];
  activeTab: RoomTab;
  selectedPropertyLabel: string;
  searchQuery?: string;
  onPressRoom: (room: RoomListItem) => void;
  onShareRoom: (room: RoomListItem) => void;
};

function BedIndicators({
  totalBeds,
  occupiedBeds,
}: {
  totalBeds: number;
  occupiedBeds: number;
}) {
  const vacantBeds = getVacantBeds({ totalBeds, occupiedBeds });
  const isAllOccupied = vacantBeds === 0 && occupiedBeds > 0;

  if (isAllOccupied) {
    const visibleOccupied = Math.min(MAX_BED_ICONS, occupiedBeds);
    const overflowOccupied = occupiedBeds - visibleOccupied;
    return (
      <View
        style={styles.bedIndicatorRow}
        accessibilityLabel={`${occupiedBeds} occupied ${occupiedBeds === 1 ? 'bed' : 'beds'}, no vacant beds`}>
        {Array.from({ length: visibleOccupied }).map((_, index) => (
          <BedSingle
            key={`occ-${index}`}
            size={20}
            color={BED_INDICATOR_COLORS.occupied}
            strokeWidth={1.9}
          />
        ))}
        {overflowOccupied > 0 ? (
          <View style={styles.overflowBadge}>
            <Text style={styles.overflowBadgeText}>+{overflowOccupied}</Text>
          </View>
        ) : null}
      </View>
    );
  }

  const visibleVacant = Math.min(MAX_BED_ICONS, vacantBeds);
  const overflowVacant = vacantBeds - visibleVacant;
  const visibleOccupied = Math.min(
    Math.max(0, MAX_BED_ICONS - visibleVacant),
    Math.max(0, occupiedBeds)
  );

  return (
    <View
      style={styles.bedIndicatorRow}
      accessibilityLabel={`${vacantBeds} vacant ${vacantBeds === 1 ? 'bed' : 'beds'}${occupiedBeds > 0 ? `, ${occupiedBeds} occupied` : ''}`}>
      {Array.from({ length: visibleVacant }).map((_, index) => (
        <BedSingle
          key={`vac-${index}`}
          size={20}
          color={BED_INDICATOR_COLORS.available}
          strokeWidth={1.9}
        />
      ))}
      {overflowVacant > 0 ? (
        <View style={styles.overflowBadge}>
          <Text style={styles.overflowBadgeText}>+{overflowVacant}</Text>
        </View>
      ) : null}
      {overflowVacant === 0 && visibleOccupied > 0
        ? Array.from({ length: visibleOccupied }).map((_, index) => (
            <BedSingle
              key={`occ-mix-${index}`}
              size={20}
              color={BED_INDICATOR_COLORS.occupied}
              strokeWidth={1.9}
            />
          ))
        : null}
    </View>
  );
}

export function RoomList({
  items,
  activeTab,
  selectedPropertyLabel,
  searchQuery,
  onPressRoom,
  onShareRoom,
}: RoomListProps) {
  const { width } = useWindowDimensions();
  const stackInfo = width < 330;
  const trimmedSearch = (searchQuery ?? '').trim();

  const emptyCopy = trimmedSearch
    ? {
        title: 'No matching rooms',
        message: `No rooms match "${trimmedSearch}" in ${selectedPropertyLabel}.`,
      }
    : activeTab === 'vacant'
      ? {
          title: 'No vacant rooms',
          message: `There are no vacant rooms for ${selectedPropertyLabel}.`,
        }
      : activeTab === 'occupied'
        ? {
            title: 'No occupied rooms',
            message: `There are no occupied or full rooms for ${selectedPropertyLabel}.`,
          }
        : {
            title: 'No rooms available',
            message: `There are no recorded rooms for ${selectedPropertyLabel}.`,
          };

  if (items.length === 0) {
    return (
      <View style={styles.emptyCard}>
        <View style={styles.emptyIconWrap}>
          <DoorOpen size={22} color={Colors.light.primary} strokeWidth={1.9} />
        </View>
        <Text style={styles.emptyTitle}>{emptyCopy.title}</Text>
        <Text style={styles.emptyMessage}>{emptyCopy.message}</Text>
      </View>
    );
  }

  return (
    <View style={styles.list}>
      {items.map((room) => {
        const meta = STATUS_META[room.status];
        const vacantBeds = getVacantBeds(room);
        const rentLabel =
          room.rentPerBed !== undefined ? formatInrAmount(room.rentPerBed) : '—';

        return (
          <Pressable
            key={room.id}
            onPress={() => onPressRoom(room)}
            accessibilityRole="button"
            accessibilityLabel={`Room ${room.roomNumber}, ${meta.label}, ${room.totalBeds} total beds, ${vacantBeds} vacant, Rent ${rentLabel} per bed, ${room.floor}`}
            style={({ pressed }) => [styles.card, pressed && styles.cardPressed]}>
            {/* Header Row */}
            <View style={styles.cardHeader}>
              <View style={styles.iconCircle}>
                <BedDouble size={20} color={Colors.light.primary} strokeWidth={1.9} />
              </View>

              <View style={styles.titleWrap}>
                <Text style={styles.roomTitle} numberOfLines={1} ellipsizeMode="tail">
                  Room {room.roomNumber}
                </Text>
                {selectedPropertyLabel === 'All Properties' ? (
                  <Text style={styles.propertySubtitle} numberOfLines={1} ellipsizeMode="tail">
                    {room.propertyName}
                  </Text>
                ) : null}
              </View>

              <View style={[styles.statusBadge, { backgroundColor: meta.bg }]}>
                <Text style={[styles.statusText, { color: meta.color }]} numberOfLines={1}>
                  {meta.label}
                </Text>
              </View>

              <Pressable
                onPress={(event) => {
                  event.stopPropagation();
                  onShareRoom(room);
                }}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel={`Share Room ${room.roomNumber}`}
                style={({ pressed }) => [styles.shareButton, pressed && styles.sharePressed]}>
                <Share2 size={16} color={Colors.light.textSecondary} strokeWidth={2} />
              </Pressable>
            </View>

            {/* Two-column Information Section */}
            <View style={[styles.infoGrid, stackInfo && styles.infoGridStacked]}>
              <View style={styles.infoCol}>
                <View style={styles.infoRow}>
                  <BedDouble size={15} color={Colors.light.textSecondary} strokeWidth={1.85} />
                  <Text style={styles.infoLabel} numberOfLines={1}>
                    Total Beds:{' '}
                    <Text style={styles.infoValueAccent}>{room.totalBeds}</Text>
                  </Text>
                </View>

                <View style={styles.infoRow}>
                  <Banknote size={15} color={Colors.light.textSecondary} strokeWidth={1.85} />
                  <Text style={styles.infoLabel} numberOfLines={1}>
                    Rent/Bed:{' '}
                    <Text style={styles.infoValueRent}>{rentLabel}</Text>
                  </Text>
                </View>
              </View>

              <View style={styles.infoCol}>
                <View style={styles.infoRow}>
                  <BedSingle size={15} color={Colors.light.textSecondary} strokeWidth={1.85} />
                  <Text style={styles.infoLabel} numberOfLines={1}>
                    Vacant:{' '}
                    <Text style={styles.infoValueVacant}>{vacantBeds}</Text>
                  </Text>
                </View>

                <View style={styles.infoRow}>
                  <Layers size={15} color={Colors.light.textSecondary} strokeWidth={1.85} />
                  <Text style={styles.infoLabel} numberOfLines={1} ellipsizeMode="tail">
                    Floor:{' '}
                    <Text style={styles.infoValueFloor}>{room.floor}</Text>
                  </Text>
                </View>
              </View>
            </View>

            {/* Bottom Bed Indicators */}
            <View style={styles.cardFooter}>
              <BedIndicators totalBeds={room.totalBeds} occupiedBeds={room.occupiedBeds} />
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  list: {
    gap: 12,
  },
  card: {
    backgroundColor: Colors.light.surface,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: Colors.light.outline,
    padding: 15,
    gap: 14,
  },
  cardPressed: {
    opacity: 0.82,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  iconCircle: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: Colors.light.primaryMuted,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  titleWrap: {
    flex: 1,
    minWidth: 0,
    gap: 1,
  },
  roomTitle: {
    fontSize: 16,
    lineHeight: 21,
    fontWeight: '600',
    color: Colors.light.text,
  },
  propertySubtitle: {
    fontSize: 12.5,
    lineHeight: 17,
    color: Colors.light.textSecondary,
  },
  statusBadge: {
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: 14,
    flexShrink: 0,
  },
  statusText: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '600',
  },
  shareButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: Colors.light.outline,
    backgroundColor: Colors.light.background,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  sharePressed: {
    opacity: 0.65,
  },
  infoGrid: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 12,
  },
  infoGridStacked: {
    flexDirection: 'column',
    gap: 8,
  },
  infoCol: {
    flex: 1,
    minWidth: 0,
    gap: 8,
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    minWidth: 0,
  },
  infoLabel: {
    flexShrink: 1,
    fontSize: 13.5,
    lineHeight: 18,
    color: Colors.light.textSecondary,
  },
  infoValueAccent: {
    fontWeight: '600',
    color: Colors.light.due,
    fontVariant: ['tabular-nums'],
  },
  infoValueRent: {
    fontWeight: '600',
    color: Colors.light.expenseText,
    fontVariant: ['tabular-nums'],
  },
  infoValueVacant: {
    fontWeight: '600',
    color: Colors.light.successText,
    fontVariant: ['tabular-nums'],
  },
  infoValueFloor: {
    fontWeight: '500',
    color: Colors.light.text,
  },
  cardFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-start',
  },
  bedIndicatorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  overflowBadge: {
    minWidth: 26,
    height: 22,
    paddingHorizontal: 7,
    borderRadius: 11,
    backgroundColor: BED_INDICATOR_COLORS.moreBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  overflowBadgeText: {
    fontSize: 12,
    fontWeight: '600',
    color: BED_INDICATOR_COLORS.moreText,
    fontVariant: ['tabular-nums'],
  },
  emptyCard: {
    backgroundColor: Colors.light.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.light.outline,
    paddingHorizontal: Spacing.four,
    paddingVertical: Spacing.five,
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
    fontSize: 15.5,
    fontWeight: '600',
    color: Colors.light.text,
    textAlign: 'center',
  },
  emptyMessage: {
    fontSize: 13.5,
    lineHeight: 19,
    color: Colors.light.textSecondary,
    textAlign: 'center',
  },
});
