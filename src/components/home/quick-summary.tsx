import { Platform, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Svg, { Circle, Ellipse, Line, Path, Rect } from 'react-native-svg';

import { Colors, Spacing } from '@/constants/theme';
import type { QuickSummaryData } from '@/types/home';

type QuickSummaryProps = {
  summary: QuickSummaryData;
  onPressTenants: () => void;
  onPressBeds: () => void;
  onPressStaff: () => void;
  onPressDues: () => void;
};

function TenantsIllustration({ size }: { size: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 48 48" fill="none">
      {/* Shoulders / suit */}
      <Path
        d="M11 42c0-7.2 5.4-12.5 13-12.5S37 34.8 37 42"
        fill="#1E3A5F"
      />
      <Path d="M24 30.5L19.5 34.5L24 41.5L28.5 34.5L24 30.5Z" fill="#FFFFFF" />
      <Path d="M24 31.8L22.4 39.2L24 41.5L25.6 39.2L24 31.8Z" fill={Colors.light.primary} />
      {/* Neck */}
      <Rect x="21" y="25" width="6" height="6.5" rx="2.5" fill="#F2C6A0" />
      {/* Ears */}
      <Circle cx="15" cy="19.5" r="2.6" fill="#F2C6A0" />
      <Circle cx="33" cy="19.5" r="2.6" fill="#F2C6A0" />
      {/* Head */}
      <Ellipse cx="24" cy="18.5" rx="9" ry="9.5" fill="#FAD7B8" />
      {/* Hair */}
      <Path
        d="M14.8 18c-.3-6.4 3.4-11 9.4-11 6.2 0 9.4 4.2 9.1 10.6-1.8-2.3-4.6-3.7-8.7-3.7-4.5 0-7.4 1.3-9.8 4.1Z"
        fill="#2E2A36"
      />
      {/* Eyes */}
      <Circle cx="20.6" cy="19.2" r="1.35" fill="#1F2937" />
      <Circle cx="27.4" cy="19.2" r="1.35" fill="#1F2937" />
      {/* Smile */}
      <Path
        d="M21.2 23.1c1 .95 4.6.95 5.6 0"
        stroke="#B46A55"
        strokeWidth={1.6}
        strokeLinecap="round"
      />
    </Svg>
  );
}

function BedsIllustration({ size }: { size: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 48 48" fill="none">
      {/* Frame legs */}
      <Rect x="7.5" y="13" width="3.5" height="28" rx="1.2" fill="#7C4A22" />
      <Rect x="21" y="21" width="3.5" height="20" rx="1.2" fill="#633818" />
      <Rect x="37" y="11" width="3.5" height="26" rx="1.2" fill="#633818" />
      {/* Lower bunk base & mattress */}
      <Path d="M9.5 31L23 38L39.5 29.5L39.5 33L23 41.5L9.5 34.5Z" fill="#9B5E2D" />
      <Path d="M10.5 28.5L23.2 35L38 27.5L25.5 21.2Z" fill="#FDE6B0" />
      <Path d="M10.5 28.5L23.2 35V37.6L10.5 31Z" fill="#E6B86A" />
      <Path d="M23.2 35L38 27.5V30.1L23.2 37.6Z" fill="#D4A152" />
      {/* Upper bunk base & mattress */}
      <Path d="M9.5 18.5L23 25.5L39.5 17L39.5 20.5L23 29L9.5 22Z" fill="#9B5E2D" />
      <Path d="M10.5 16L23.2 22.5L38 15L25.5 8.8Z" fill="#FEF1CE" />
      <Path d="M10.5 16L23.2 22.5V25.1L10.5 18.6Z" fill="#F4C77A" />
      <Path d="M23.2 22.5L38 15V17.6L23.2 25.1Z" fill="#DFAD5D" />
      {/* Top pillow */}
      <Path d="M23 12.2L29.5 9L34.5 11.5L28 14.7Z" fill="#FFFFFF" />
      <Path d="M23 12.2L28 14.7V16.4L23 13.9Z" fill="#DCE6F5" />
      {/* Ladder rungs */}
      <Line x1="29.5" y1="22.5" x2="29.5" y2="39" stroke="#7C4A22" strokeWidth={2.2} strokeLinecap="round" />
      <Line x1="34.5" y1="20" x2="34.5" y2="36.5" stroke="#7C4A22" strokeWidth={2.2} strokeLinecap="round" />
      <Line x1="29.5" y1="27" x2="34.5" y2="24.5" stroke="#9B5E2D" strokeWidth={2} />
      <Line x1="29.5" y1="32" x2="34.5" y2="29.5" stroke="#9B5E2D" strokeWidth={2} />
      {/* Safety rail */}
      <Path d="M10.5 13L22.5 19" stroke="#B67338" strokeWidth={2} strokeLinecap="round" />
    </Svg>
  );
}

function StaffIllustration({ size }: { size: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 48 48" fill="none">
      {/* Shirt */}
      <Path
        d="M11 42c0-7.2 5.4-12.5 13-12.5S37 34.8 37 42"
        fill={Colors.light.primary}
      />
      <Path d="M20.5 29.8L24 34L27.5 29.8" stroke="#FFFFFF" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
      {/* Neck */}
      <Rect x="21" y="25" width="6" height="6.5" rx="2.5" fill="#F2C6A0" />
      {/* Head */}
      <Ellipse cx="24" cy="18.5" rx="8.8" ry="9.2" fill="#FAD7B8" />
      {/* Hair */}
      <Path
        d="M15 17.5c-.2-6.2 3.4-10.5 9-10.5 5.8 0 9.2 4.3 9 10.5-1.9-2.2-4.7-3.4-8.8-3.4-4.2 0-7.1 1.2-9.2 3.4Z"
        fill="#3B2F2F"
      />
      {/* Headset band & ear cups */}
      <Path
        d="M13.8 20.5c0-6.2 4.5-11.2 10.2-11.2s10.2 5 10.2 11.2"
        stroke="#1E293B"
        strokeWidth={2.3}
        strokeLinecap="round"
      />
      <Rect x="11.5" y="17.5" width="4" height="6.8" rx="2" fill="#1E293B" />
      <Rect x="32.5" y="17.5" width="4" height="6.8" rx="2" fill="#1E293B" />
      {/* Mic boom */}
      <Path
        d="M14 23.5c1.5 3 4.8 4.1 8.5 4.1"
        stroke="#1E293B"
        strokeWidth={1.7}
        strokeLinecap="round"
      />
      <Circle cx="23.2" cy="27.6" r="1.4" fill="#1E293B" />
      {/* Eyes */}
      <Circle cx="20.7" cy="19.3" r="1.3" fill="#1F2937" />
      <Circle cx="27.3" cy="19.3" r="1.3" fill="#1F2937" />
      {/* Smile */}
      <Path
        d="M21.4 23c.9.85 4.3.85 5.2 0"
        stroke="#B46A55"
        strokeWidth={1.55}
        strokeLinecap="round"
      />
    </Svg>
  );
}

function DuesIllustration({ size }: { size: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 48 48" fill="none">
      {/* Back banknote */}
      <Path
        d="M10.5 14L33.5 9L37 22.5L14 27.5Z"
        fill="#4ADE80"
        stroke="#16A34A"
        strokeWidth={1.2}
      />
      {/* Middle banknote */}
      <Path
        d="M7 19.5L31.5 15L34.5 29L10 33.5Z"
        fill="#22C55E"
        stroke="#15803D"
        strokeWidth={1.2}
      />
      {/* Front banknote */}
      <Rect
        x="7"
        y="22"
        width="25"
        height="14.5"
        rx="2.6"
        fill="#16A36A"
        stroke="#0F7A4D"
        strokeWidth={1.2}
      />
      <Circle cx="19.5" cy="29.25" r="4.2" fill="#86EFAC" opacity={0.85} />
      {/* Rupee mark on front note */}
      <Path
        d="M17.8 27.2h3.4M17.8 28.6h3.4M18.6 27.2c1.2 0 1.8.45 1.8 1.25 0 .85-.65 1.35-1.8 1.35h-.6l2.1 1.7"
        stroke="#0F7A4D"
        strokeWidth={1.15}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* Amber hourglass accent */}
      <Path d="M31.5 26.5h9.5" stroke="#B45309" strokeWidth={2} strokeLinecap="round" />
      <Path d="M31.5 39.5h9.5" stroke="#B45309" strokeWidth={2} strokeLinecap="round" />
      <Path
        d="M32.8 27.5c0 3.2 2.1 4.6 3.45 5.5 1.35-.9 3.45-2.3 3.45-5.5Z"
        fill="#FEF3C7"
        stroke="#D97706"
        strokeWidth={1.25}
      />
      <Path
        d="M32.8 38.5c0-3.2 2.1-4.6 3.45-5.5 1.35.9 3.45 2.3 3.45 5.5Z"
        fill="#FDE68A"
        stroke="#D97706"
        strokeWidth={1.25}
      />
      <Path d="M34.2 38h4.1l-2.05-2.8Z" fill="#D97706" />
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
  const artSize = isCompact ? 42 : 48;

  const items = [
    {
      key: 'tenants',
      label: 'Tenants',
      value: String(summary.tenantsCount),
      illustration: <TenantsIllustration size={artSize} />,
      valueColor: Colors.light.text,
      onPress: onPressTenants,
      accessibilityLabel: `Tenants: ${summary.tenantsCount}`,
    },
    {
      key: 'beds',
      label: 'Beds',
      value: String(summary.bedsCount),
      illustration: <BedsIllustration size={artSize} />,
      valueColor: Colors.light.text,
      onPress: onPressBeds,
      accessibilityLabel: `Beds: ${summary.bedsCount}`,
    },
    {
      key: 'staff',
      label: 'Staff',
      value: String(summary.staffCount),
      illustration: <StaffIllustration size={artSize} />,
      valueColor: Colors.light.text,
      onPress: onPressStaff,
      accessibilityLabel: `Staff: ${summary.staffCount}`,
    },
    {
      key: 'dues',
      label: 'Dues',
      value: String(summary.duesCount),
      illustration: <DuesIllustration size={artSize} />,
      valueColor: Colors.light.due,
      onPress: onPressDues,
      accessibilityLabel: `Outstanding dues count: ${summary.duesCount}`,
    },
  ] as const;

  return (
    <View style={styles.section}>
      <View style={[styles.row, isCompact ? styles.rowCompact : styles.rowRegular]}>
        {items.map((item) => (
          <Pressable
            key={item.key}
            onPress={item.onPress}
            accessibilityRole="button"
            accessibilityLabel={item.accessibilityLabel}
            style={({ pressed }) => [styles.item, pressed && styles.itemPressed]}>
            <View style={[styles.illustrationSlot, { height: artSize }]}>
              {item.illustration}
            </View>
            <View style={styles.card}>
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
          </Pressable>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    paddingHorizontal: Spacing.three,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-end',
  },
  rowCompact: {
    gap: 7,
  },
  rowRegular: {
    gap: 10,
  },
  item: {
    flex: 1,
    minWidth: 0,
    alignItems: 'center',
  },
  itemPressed: {
    opacity: 0.78,
    transform: [{ scale: 0.98 }],
  },
  illustrationSlot: {
    width: '100%',
    alignItems: 'center',
    justifyContent: 'flex-end',
    marginBottom: -3,
    zIndex: 1,
  },
  card: {
    width: '100%',
    backgroundColor: Colors.light.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.light.border,
    paddingVertical: 10,
    paddingHorizontal: 4,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    ...Platform.select({
      ios: {
        shadowColor: Colors.light.shadow,
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.04,
        shadowRadius: 6,
      },
      android: {
        elevation: 1,
      },
      web: {
        boxShadow: '0 2px 6px rgba(15, 23, 42, 0.04)',
      },
    }),
  },
  value: {
    fontSize: 17,
    lineHeight: 21,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
    textAlign: 'center',
  },
  label: {
    fontSize: 12.5,
    lineHeight: 16.5,
    fontWeight: '500',
    color: Colors.light.textSecondary,
    textAlign: 'center',
  },
});
