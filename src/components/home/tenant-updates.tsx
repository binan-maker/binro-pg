import { Clock, IndianRupee } from 'lucide-react-native';
import {
    Platform,
    Pressable,
    StyleSheet,
    Text,
    View,
} from 'react-native';
import Svg, { Circle, Line, Path } from 'react-native-svg';

import { Colors, Spacing, SurfaceOutline, Typography } from '@/constants/theme';
import { formatINR } from '@/utils/finance';

const ICON_SIZE = 22;
const ICON_STROKE = 1.5;

/**
 * Person silhouette heading into a doorway frame (Move-in).
 */
function MoveInPersonIcon({
  size = ICON_SIZE,
  color = Colors.light.text,
}: {
  size?: number;
  color?: string;
}) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Circle cx="7.5" cy="7.5" r="2.9" stroke={color} strokeWidth={ICON_STROKE} />
      <Path
        d="M2.5 19.2c0-2.9 2.2-5 5-5 1.5 0 2.9.6 3.8 1.6"
        stroke={color}
        strokeWidth={ICON_STROKE}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Path
        d="M16 4.2h3.2a1.5 1.5 0 0 1 1.5 1.5v12.6a1.5 1.5 0 0 1-1.5 1.5H16"
        stroke={color}
        strokeWidth={ICON_STROKE}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Line
        x1="11.2"
        y1="12"
        x2="17.5"
        y2="12"
        stroke={color}
        strokeWidth={ICON_STROKE}
        strokeLinecap="round"
      />
      <Path
        d="M15.1 9.6 17.5 12l-2.4 2.4"
        stroke={color}
        strokeWidth={ICON_STROKE}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

/**
 * Person silhouette stepping out from a doorway frame (Move-out).
 */
function MoveOutPersonIcon({
  size = ICON_SIZE,
  color = Colors.light.text,
}: {
  size?: number;
  color?: string;
}) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M7.5 4.2H4.3a1.5 1.5 0 0 0-1.5 1.5v12.6a1.5 1.5 0 0 0 1.5 1.5h3.2"
        stroke={color}
        strokeWidth={ICON_STROKE}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Line
        x1="6.5"
        y1="12"
        x2="11.6"
        y2="12"
        stroke={color}
        strokeWidth={ICON_STROKE}
        strokeLinecap="round"
      />
      <Path
        d="M9.6 9.8 11.8 12l-2.2 2.2"
        stroke={color}
        strokeWidth={ICON_STROKE}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Circle cx="16.8" cy="7.5" r="2.9" stroke={color} strokeWidth={ICON_STROKE} />
      <Path
        d="M12.2 19.2c0-2.9 2-5 4.6-5s4.6 2.1 4.6 5"
        stroke={color}
        strokeWidth={ICON_STROKE}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

type TenantUpdatesProps = {
  readyToMoveInCount: number;
  readyToMoveOutCount: number;
  pendingDepositAmount: number;
  onPressMoveOut?: () => void;
  onPressPendingDeposit?: () => void;
};

export function TenantUpdates({
  readyToMoveInCount,
  readyToMoveOutCount,
  pendingDepositAmount,
  onPressMoveOut,
  onPressPendingDeposit,
}: TenantUpdatesProps) {
  return (
    <View style={styles.section}>
      <View style={styles.headerRow}>
        <Text style={styles.heading}>Tenant Updates</Text>
      </View>

      <View style={styles.cardsStack}>
        {/* 1. Ready to Move-in (not clickable until Next Booking / move-in status exists) */}
        <View
          style={styles.card}
          accessible
          accessibilityLabel={`Ready to Move-in: ${readyToMoveInCount}`}>
          <View style={styles.iconSlot}>
            <MoveInPersonIcon size={ICON_SIZE} color={Colors.light.text} />
          </View>

          <View style={styles.content}>
            <Text style={styles.value}>{readyToMoveInCount}</Text>
            <Text style={styles.label} numberOfLines={1}>
              Ready to Move-in
            </Text>
          </View>
        </View>

        {/* 2. Ready to Move-out */}
        <Pressable
          disabled={!onPressMoveOut}
          onPress={onPressMoveOut}
          accessibilityRole="button"
          accessibilityLabel={`Ready to Move-out: ${readyToMoveOutCount}. Open Tenants view.`}
          style={({ pressed }) => [styles.card, pressed && onPressMoveOut && styles.pressed]}>
          <View style={styles.iconSlot}>
            <MoveOutPersonIcon size={ICON_SIZE} color={Colors.light.text} />
          </View>

          <View style={styles.content}>
            <Text style={styles.value}>{readyToMoveOutCount}</Text>
            <Text style={styles.label} numberOfLines={1}>
              Ready to Move-out
            </Text>
          </View>
        </Pressable>

        {/* 3. Security Deposit Pending */}
        <Pressable
          disabled={!onPressPendingDeposit}
          onPress={onPressPendingDeposit}
          accessibilityRole="button"
          accessibilityLabel={`Security Deposit Pending: ${formatINR(pendingDepositAmount)}. Open Finance dues view.`}
          style={({ pressed }) => [
            styles.card,
            pressed && onPressPendingDeposit && styles.pressed,
          ]}>
          <View style={styles.iconSlot}>
            <IndianRupee size={19} color={Colors.light.text} strokeWidth={ICON_STROKE} />
            <View style={styles.clockBadge}>
              <Clock size={11} color={Colors.light.text} strokeWidth={1.7} />
            </View>
          </View>

          <View style={styles.content}>
            <Text style={styles.value}>{formatINR(pendingDepositAmount)}</Text>
            <Text style={styles.label} numberOfLines={1}>
              Security Deposit Pending
            </Text>
          </View>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    gap: 8,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.three,
  },
  heading: {
    ...Typography.sectionHeading,
    fontSize: 16.5,
    fontWeight: '500',
    color: Colors.light.text,
  },
  cardsStack: {
    gap: 10,
  },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginHorizontal: Spacing.three,
    paddingHorizontal: 14,
    paddingVertical: 13,
    minHeight: 54,
    backgroundColor: Colors.light.surface,
    borderRadius: 14,
    ...SurfaceOutline,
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
    width: 30,
    height: 30,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
    flexShrink: 0,
  },
  clockBadge: {
    position: 'absolute',
    right: 0,
    bottom: 1,
    width: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: Colors.light.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  content: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  value: {
    fontSize: 17,
    lineHeight: 22,
    fontWeight: '500',
    color: Colors.light.text,
    fontVariant: ['tabular-nums'],
    includeFontPadding: false,
  },
  label: {
    fontSize: 13.5,
    lineHeight: 19,
    fontWeight: '400',
    color: Colors.light.text,
    flexShrink: 1,
  },
  pressed: {
    opacity: 0.72,
  },
});
