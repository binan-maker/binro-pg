import { Platform, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Svg, { Circle, Line, Path, Rect } from 'react-native-svg';

import { Colors } from '@/constants/theme';
import type { QuickSummaryData } from '@/types/home';

type QuickSummaryProps = {
  summary: QuickSummaryData;
  onPressTenants: () => void;
  onPressBeds: () => void;
  onPressStaff: () => void;
  onPressDues: () => void;
};

const ICON_SLATE = '#334155';
const ICON_BLUE = '#3974E8';
const ICON_BLUE_SOFT = '#EAF2FF';
const ICON_AMBER = Colors.light.due;
const ICON_AMBER_SOFT = '#FEF3C7';
const ICON_STROKE = 1.35;
const ICON_INNER_STROKE = 1.2;

/**
 * Clean profile silhouette representing active tenants (primary + subtle secondary profile).
 */
function TenantsIcon({ size }: { size: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      {/* Subtle secondary profile indicating multiple residents */}
      <Circle cx="16.5" cy="8.5" r="2.6" fill={ICON_BLUE_SOFT} stroke={ICON_BLUE} strokeWidth={ICON_INNER_STROKE} />
      <Path
        d="M19.8 18.8v-1.2a3.3 3.3 0 0 0-2.6-3.23"
        stroke={ICON_BLUE}
        strokeWidth={ICON_INNER_STROKE}
        strokeLinecap="round"
      />
      {/* Primary person profile */}
      <Circle cx="9.5" cy="8" r="3.4" fill={ICON_BLUE_SOFT} stroke={ICON_SLATE} strokeWidth={ICON_STROKE} />
      <Path
        d="M3.5 19.2v-1.4a5.2 5.2 0 0 1 5.2-5.2h1.6a5.2 5.2 0 0 1 5.2 5.2v1.4"
        fill="#F8FAFC"
        stroke={ICON_SLATE}
        strokeWidth={ICON_STROKE}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

/**
 * Minimal architectural bed visual representing room capacity & occupied/available beds.
 */
function BedsIcon({ size }: { size: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      {/* Headboard and side frame posts */}
      <Line x1="3" y1="6.5" x2="3" y2="18.5" stroke={ICON_SLATE} strokeWidth={ICON_STROKE} strokeLinecap="round" />
      <Line x1="21" y1="12.5" x2="21" y2="18.5" stroke={ICON_SLATE} strokeWidth={ICON_STROKE} strokeLinecap="round" />
      {/* Pillow */}
      <Rect
        x="5.3"
        y="9.2"
        width="4.4"
        height="3.2"
        rx="1.1"
        fill={ICON_BLUE_SOFT}
        stroke={ICON_BLUE}
        strokeWidth={ICON_INNER_STROKE}
      />
      {/* Mattress / blanket */}
      <Path
        d="M3 12.6h15.6a2.4 2.4 0 0 1 2.4 2.4v.9H3v-3.3Z"
        fill="#F8FAFC"
        stroke={ICON_SLATE}
        strokeWidth={ICON_STROKE}
        strokeLinejoin="round"
      />
      {/* Occupied blanket highlight */}
      <Path
        d="M11.6 12.6h7a2.4 2.4 0 0 1 2.4 2.4v.9h-9.4v-3.3Z"
        fill={ICON_BLUE_SOFT}
        stroke={ICON_SLATE}
        strokeWidth={ICON_STROKE}
        strokeLinejoin="round"
      />
      {/* Base rail */}
      <Line x1="3" y1="15.9" x2="21" y2="15.9" stroke={ICON_SLATE} strokeWidth={ICON_STROKE} strokeLinecap="round" />
    </Svg>
  );
}

/**
 * Refined support representative visual (person profile wearing headset & mic).
 */
function StaffIcon({ size }: { size: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      {/* Head & shoulders */}
      <Circle cx="12" cy="10.2" r="3.4" fill="#F8FAFC" stroke={ICON_SLATE} strokeWidth={ICON_STROKE} />
      <Path
        d="M5.6 19.6a6.4 6.4 0 0 1 12.8 0"
        fill="#F8FAFC"
        stroke={ICON_SLATE}
        strokeWidth={ICON_STROKE}
        strokeLinecap="round"
      />
      {/* Headset arch */}
      <Path
        d="M6.6 10.6V9.4a5.4 5.4 0 0 1 10.8 0v1.2"
        stroke={ICON_BLUE}
        strokeWidth={ICON_STROKE}
        strokeLinecap="round"
      />
      {/* Left & right earcups */}
      <Rect x="5.1" y="9.6" width="2.3" height="4.2" rx="1.1" fill={ICON_BLUE_SOFT} stroke={ICON_BLUE} strokeWidth={ICON_INNER_STROKE} />
      <Rect x="16.6" y="9.6" width="2.3" height="4.2" rx="1.1" fill={ICON_BLUE_SOFT} stroke={ICON_BLUE} strokeWidth={ICON_INNER_STROKE} />
      {/* Subtle boom microphone */}
      <Path
        d="M17.2 13.8a3.2 3.2 0 0 1-3 2.1h-1"
        stroke={ICON_BLUE}
        strokeWidth={ICON_INNER_STROKE}
        strokeLinecap="round"
      />
      <Circle cx="12.6" cy="15.9" r="0.8" fill={ICON_BLUE} />
    </Svg>
  );
}

/**
 * Refined pending-rent visual combining a layered rupee bill with a subtle pending clock badge.
 */
function DuesIcon({ size }: { size: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      {/* Back note outline */}
      <Path
        d="M5.5 7.5V6a1.4 1.4 0 0 1 1.4-1.4h11.2A1.4 1.4 0 0 1 19.5 6v6.5"
        stroke={ICON_SLATE}
        strokeWidth={ICON_INNER_STROKE}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* Front rupee bill */}
      <Rect
        x="2.8"
        y="7.8"
        width="14.6"
        height="10.2"
        rx="2"
        fill={ICON_AMBER_SOFT}
        stroke={ICON_SLATE}
        strokeWidth={ICON_STROKE}
      />
      {/* Clean Rupee symbol */}
      <Line x1="7.8" y1="10.5" x2="12.2" y2="10.5" stroke={ICON_AMBER} strokeWidth={ICON_INNER_STROKE} strokeLinecap="round" />
      <Line x1="7.8" y1="12.2" x2="12.2" y2="12.2" stroke={ICON_AMBER} strokeWidth={ICON_INNER_STROKE} strokeLinecap="round" />
      <Path
        d="M9.1 10.5c1.55 0 2.25.62 2.25 1.65 0 1.08-.8 1.68-2.25 1.68H8.1l2.85 2.15"
        stroke={ICON_AMBER}
        strokeWidth={ICON_INNER_STROKE}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* Small pending-clock badge */}
      <Circle cx="18.1" cy="16.9" r="3.6" fill="#FFFFFF" stroke={ICON_AMBER} strokeWidth={ICON_STROKE} />
      <Path
        d="M18.1 15.2v1.85l1.25.75"
        stroke={ICON_AMBER}
        strokeWidth={1.15}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

export function QuickSummary({
  summary,
  onPressTenants,
  onPressBeds,
  onPressStaff,
  onPressDues,
}: QuickSummaryProps) {
  const { width } = useWindowDimensions();
  const isCompact = width < 360;
  const iconSize = isCompact ? 22 : 24;

  const items = [
    {
      key: 'tenants',
      label: 'Tenants',
      value: String(summary.tenantsCount),
      icon: <TenantsIcon size={iconSize} />,
      valueColor: Colors.light.text,
      onPress: onPressTenants,
      accessibilityLabel: `Tenants: ${summary.tenantsCount}`,
    },
    {
      key: 'beds',
      label: 'Beds',
      value: String(summary.bedsCount),
      icon: <BedsIcon size={iconSize} />,
      valueColor: Colors.light.text,
      onPress: onPressBeds,
      accessibilityLabel: `Beds: ${summary.bedsCount}`,
    },
    {
      key: 'staff',
      label: 'Staff',
      value: String(summary.staffCount),
      icon: <StaffIcon size={iconSize} />,
      valueColor: Colors.light.text,
      onPress: onPressStaff,
      accessibilityLabel: `Staff: ${summary.staffCount}`,
    },
    {
      key: 'dues',
      label: 'Dues',
      value: String(summary.duesCount),
      icon: <DuesIcon size={iconSize} />,
      valueColor: Colors.light.due,
      onPress: onPressDues,
      accessibilityLabel: `Outstanding dues count: ${summary.duesCount}`,
    },
  ] as const;

  return (
    <View style={[styles.section, isCompact ? styles.sectionCompact : styles.sectionRegular]}>
      <View style={[styles.row, isCompact ? styles.rowCompact : styles.rowRegular]}>
        {items.map((item) => (
          <Pressable
            key={item.key}
            onPress={item.onPress}
            accessibilityRole="button"
            accessibilityLabel={item.accessibilityLabel}
            style={({ pressed }) => [styles.item, pressed && styles.itemPressed]}>
            <View style={styles.card}>
              <View style={styles.iconSlot}>{item.icon}</View>
              <View style={styles.textGroup}>
                <Text
                  style={[styles.value, { color: item.valueColor }]}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.78}>
                  {item.value}
                </Text>
                <Text
                  style={styles.label}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.82}>
                  {item.label}
                </Text>
              </View>
            </View>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    width: '100%',
  },
  sectionCompact: {
    paddingHorizontal: 12,
  },
  sectionRegular: {
    paddingHorizontal: 14,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'stretch',
  },
  rowCompact: {
    gap: 5,
  },
  rowRegular: {
    gap: 6,
  },
  item: {
    flex: 1,
    minWidth: 0,
  },
  itemPressed: {
    opacity: 0.78,
    transform: [{ scale: 0.99 }],
  },
  card: {
    flex: 1,
    width: '100%',
    backgroundColor: Colors.light.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.light.outline,
    paddingTop: 8,
    paddingBottom: 8,
    paddingHorizontal: 4,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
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
  iconSlot: {
    height: 25,
    alignItems: 'center',
    justifyContent: 'center',
  },
  textGroup: {
    alignItems: 'center',
    gap: 1,
  },
  value: {
    fontSize: 18,
    lineHeight: 21,
    fontWeight: '400',
    fontVariant: ['tabular-nums'],
    includeFontPadding: false,
    textAlign: 'center',
  },
  label: {
    fontSize: 12,
    lineHeight: 15,
    fontWeight: '400',
    color: Colors.light.textSecondary,
    textAlign: 'center',
  },
});
