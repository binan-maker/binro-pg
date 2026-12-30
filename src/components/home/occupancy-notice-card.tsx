import { BedDouble, CalendarClock, ChevronRight } from 'lucide-react-native';
import {
    Platform,
    Pressable,
    StyleSheet,
    Text,
    useWindowDimensions,
    View,
} from 'react-native';

import { Colors, Spacing, SurfaceOutline } from '@/constants/theme';

type OccupancyNoticeCardProps = {
  vacantBeds: number;
  totalBeds: number;
  noticeCount: number;
  totalTenantsCount: number;
  onPressVacantBeds: () => void;
  onPressNoticePeriod: () => void;
};

export function OccupancyNoticeCard({
  vacantBeds,
  totalBeds,
  noticeCount,
  totalTenantsCount,
  onPressVacantBeds,
  onPressNoticePeriod,
}: OccupancyNoticeCardProps) {
  const { width } = useWindowDimensions();
  const isCompact = width < 360;
  const iconCircleSize = isCompact ? 34 : 38;
  const iconSize = isCompact ? 16 : 18;

  return (
    <View style={[styles.card, isCompact && styles.cardCompact]}>
      <Pressable
        onPress={onPressVacantBeds}
        accessibilityRole="button"
        accessibilityLabel={`Vacant Beds: ${vacantBeds} out of ${totalBeds}. Open Property rooms view.`}
        style={({ pressed }) => [
          styles.column,
          isCompact && styles.columnCompact,
          pressed && styles.pressed,
        ]}>
        <View
          style={[
            styles.iconCircle,
            {
              width: iconCircleSize,
              height: iconCircleSize,
              borderRadius: iconCircleSize / 2,
            },
          ]}>
          <BedDouble size={iconSize} color={Colors.light.text} strokeWidth={1.5} />
        </View>

        <View style={styles.textGroup}>
          <View style={styles.valueRow}>
            <Text
              style={styles.value}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.8}>
              {vacantBeds}
              <Text style={styles.slash}> / </Text>
              <Text style={styles.totalValue}>{totalBeds}</Text>
            </Text>
            <ChevronRight
              size={14}
              color={Colors.light.textSecondary}
              strokeWidth={1.8}
              style={styles.chevron}
            />
          </View>
          <Text style={styles.label} numberOfLines={1}>
            Vacant Beds
          </Text>
        </View>
      </Pressable>

      <View style={styles.divider} />

      <Pressable
        onPress={onPressNoticePeriod}
        accessibilityRole="button"
        accessibilityLabel={`Notice Period: ${noticeCount} out of ${totalTenantsCount} tenants. Open Tenants view.`}
        style={({ pressed }) => [
          styles.column,
          isCompact && styles.columnCompact,
          pressed && styles.pressed,
        ]}>
        <View
          style={[
            styles.iconCircle,
            {
              width: iconCircleSize,
              height: iconCircleSize,
              borderRadius: iconCircleSize / 2,
            },
          ]}>
          <CalendarClock size={iconSize} color={Colors.light.text} strokeWidth={1.5} />
        </View>

        <View style={styles.textGroup}>
          <View style={styles.valueRow}>
            <Text
              style={styles.value}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.8}>
              {noticeCount}
              <Text style={styles.slash}> / </Text>
              <Text style={styles.totalValue}>{totalTenantsCount}</Text>
            </Text>
            <ChevronRight
              size={14}
              color={Colors.light.textSecondary}
              strokeWidth={1.8}
              style={styles.chevron}
            />
          </View>
          <Text style={styles.label} numberOfLines={1}>
            Notice Period
          </Text>
        </View>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: Spacing.three,
    backgroundColor: Colors.light.surface,
    borderRadius: 14,
    ...SurfaceOutline,
    paddingHorizontal: 14,
    paddingVertical: 15,
    ...Platform.select({
      ios: {
        shadowOpacity: 0,
        shadowRadius: 0,
      },
      android: {
        elevation: 0,
      },
      web: {
        boxShadow: 'none',
      },
    }),
  },
  cardCompact: {
    paddingHorizontal: 10,
    paddingVertical: 13,
  },
  column: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 6,
  },
  columnCompact: {
    gap: 8,
    paddingHorizontal: 4,
  },
  iconCircle: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.light.backgroundElement,
    borderWidth: 1,
    borderColor: Colors.light.border,
    flexShrink: 0,
  },
  textGroup: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  valueRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  value: {
    flexShrink: 1,
    fontSize: 16.5,
    lineHeight: 20,
    fontWeight: '500',
    color: Colors.light.text,
    fontVariant: ['tabular-nums'],
    includeFontPadding: false,
  },
  slash: {
    fontSize: 14,
    fontWeight: '400',
    color: Colors.light.textMuted,
  },
  totalValue: {
    fontSize: 15,
    fontWeight: '400',
    color: Colors.light.textSecondary,
    fontVariant: ['tabular-nums'],
  },
  chevron: {
    flexShrink: 0,
  },
  label: {
    fontSize: 12.5,
    lineHeight: 16,
    fontWeight: '400',
    color: Colors.light.textSecondary,
  },
  divider: {
    width: 1,
    height: 36,
    alignSelf: 'center',
    backgroundColor: Colors.light.border,
    marginHorizontal: 4,
  },
  pressed: {
    opacity: 0.72,
  },
});
