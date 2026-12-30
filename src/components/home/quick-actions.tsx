import {
  Building2,
  ChevronRight,
  CreditCard,
  FilePlus2,
  FileText,
  MailPlus,
  ReceiptIndianRupee,
  UserPlus,
  UserRoundPlus,
  Wallet,
  X,
  type LucideIcon,
} from 'lucide-react-native';
import { useState } from 'react';
import {
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { SheetOverlayModal } from '@/components/ui/sheet-overlay-modal';

import { Colors, MaxContentWidth, Spacing } from '@/constants/theme';

export type QuickActionId =
  | 'add-tenant'
  | 'record-payment'
  | 'add-dues'
  | 'add-staff'
  | 'view-dues'
  | 'agreements'
  | 'view-collection'
  | 'invite-staff'
  | 'property-details';

type QuickActionItem = {
  id: QuickActionId;
  label: string;
  icon: LucideIcon;
  tone: 'primary' | 'due';
};

const QUICK_ACTIONS: readonly QuickActionItem[] = [
  { id: 'add-tenant', label: 'Add Tenant', icon: UserPlus, tone: 'primary' },
  { id: 'record-payment', label: 'Record Payment', icon: CreditCard, tone: 'primary' },
  { id: 'add-dues', label: 'Add Dues', icon: FilePlus2, tone: 'due' },
  { id: 'add-staff', label: 'Add Staff', icon: UserRoundPlus, tone: 'primary' },
  { id: 'view-dues', label: 'View Dues', icon: ReceiptIndianRupee, tone: 'due' },
  { id: 'agreements', label: 'Agreements', icon: FileText, tone: 'primary' },
  { id: 'view-collection', label: 'View Collection', icon: Wallet, tone: 'primary' },
  { id: 'invite-staff', label: 'Invite Staff', icon: MailPlus, tone: 'primary' },
  { id: 'property-details', label: 'Property Details', icon: Building2, tone: 'primary' },
];

const ROW_COUNT = 3;
const GRID_COLUMNS = Math.ceil(QUICK_ACTIONS.length / ROW_COUNT);

const QUICK_ACTION_ROWS: readonly (readonly QuickActionItem[])[] = Array.from(
  { length: ROW_COUNT },
  (_, rowIndex) =>
    QUICK_ACTIONS.slice(
      rowIndex * GRID_COLUMNS,
      (rowIndex + 1) * GRID_COLUMNS
    )
);

type QuickActionsProps = {
  onPressAction: (actionId: QuickActionId, label: string) => void;
};

export function QuickActions({ onPressAction }: QuickActionsProps) {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [sheetVisible, setSheetVisible] = useState(false);

  const sheetColumns = width < 360 ? 3 : 4;
  const sheetTileWidth = sheetColumns === 3 ? '31.5%' : '23.2%';
  const sheetMaxHeight = Math.max(400, Math.round(height * 0.72));

  const gridWidth = Math.min(width, MaxContentWidth) - Spacing.three * 2;
  const colGap = width < 360 ? 10 : 12;
  const cellWidth = (gridWidth - colGap * (GRID_COLUMNS - 1)) / GRID_COLUMNS;
  const iconBoxSize = Math.min(62, Math.max(54, Math.floor(cellWidth * 0.6)));
  const iconBoxRadius = Math.round(iconBoxSize * 0.27);
  const iconSize = iconBoxSize < 58 ? 24 : 26;
  const labelFontSize = width < 360 ? 12 : 12.5;
  const labelLineHeight = width < 360 ? 15.5 : 16.5;

  return (
    <View style={styles.section}>
      <View style={styles.headerRow}>
        <Text style={styles.heading}>Quick Actions</Text>
        <Pressable
          onPress={() => setSheetVisible(true)}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel="View all quick actions"
          style={({ pressed }) => [styles.viewMoreButton, pressed && styles.pressed]}>
          <Text style={styles.viewMoreText}>View More</Text>
          <ChevronRight size={16} color={Colors.light.text} strokeWidth={2.2} />
        </Pressable>
      </View>

      <View style={styles.grid}>
        {QUICK_ACTION_ROWS.map((row, rowIndex) => {
          const emptySlots = GRID_COLUMNS - row.length;
          return (
            <View key={`row-${rowIndex}`} style={[styles.gridRow, { gap: colGap }]}>
              {row.map((action) => {
                const IconComponent = action.icon;
                const colors = getActionTone(action.tone);

                return (
                  <Pressable
                    key={action.id}
                    onPress={() => onPressAction(action.id, action.label)}
                    accessibilityRole="button"
                    accessibilityLabel={action.label}
                    style={({ pressed }) => [styles.gridItem, pressed && styles.tilePressed]}>
                    <View
                      style={[
                        styles.iconBox,
                        {
                          width: iconBoxSize,
                          height: iconBoxSize,
                          borderRadius: iconBoxRadius,
                        },
                      ]}>
                      <IconComponent size={iconSize} color={colors.accent} strokeWidth={1.75} />
                    </View>
                    <Text
                      style={[
                        styles.label,
                        { fontSize: labelFontSize, lineHeight: labelLineHeight },
                      ]}
                      numberOfLines={2}
                      adjustsFontSizeToFit
                      minimumFontScale={0.85}>
                      {action.label}
                    </Text>
                  </Pressable>
                );
              })}
              {emptySlots > 0
                ? Array.from({ length: emptySlots }).map((_, spacerIndex) => (
                    <View key={`spacer-${rowIndex}-${spacerIndex}`} style={styles.gridSpacer} />
                  ))
                : null}
            </View>
          );
        })}
      </View>

      <SheetOverlayModal
        visible={sheetVisible}
        onRequestClose={() => setSheetVisible(false)}
        backdropAccessibilityLabel="Close All Quick Actions sheet"
        sheetStyle={[
          styles.sheet,
          {
            maxHeight: sheetMaxHeight,
            paddingBottom: Math.max(insets.bottom, Spacing.four),
          },
        ]}>
        <View style={styles.handle} />

            <View style={styles.sheetHeader}>
              <Text style={styles.sheetTitle}>All Quick Actions</Text>
              <Pressable
                onPress={() => setSheetVisible(false)}
                hitSlop={10}
                accessibilityRole="button"
                accessibilityLabel="Close All Quick Actions"
                style={({ pressed }) => [styles.closeButton, pressed && styles.pressed]}>
                <X size={17} color={Colors.light.textSecondary} strokeWidth={1.8} />
              </Pressable>
            </View>

            <ScrollView
              showsVerticalScrollIndicator={false}
              contentContainerStyle={styles.sheetGrid}>
              {QUICK_ACTIONS.map((action) => {
                const IconComponent = action.icon;
                const colors = getActionTone(action.tone);

                return (
                  <Pressable
                    key={action.id}
                    onPress={() => {
                      setSheetVisible(false);
                      onPressAction(action.id, action.label);
                    }}
                    accessibilityRole="button"
                    accessibilityLabel={action.label}
                    style={({ pressed }) => [
                      styles.sheetItem,
                      { width: sheetTileWidth },
                      pressed && styles.tilePressed,
                    ]}>
                    <View style={styles.sheetIconBox}>
                      <IconComponent size={24} color={colors.accent} strokeWidth={1.75} />
                    </View>
                    <Text style={styles.sheetLabel} numberOfLines={2}>
                      {action.label}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
      </SheetOverlayModal>
    </View>
  );
}

function getActionTone(tone: QuickActionItem['tone']) {
  if (tone === 'due') {
    return { accent: Colors.light.due };
  }
  return { accent: Colors.light.text };
}

const styles = StyleSheet.create({
  section: {
    gap: 10,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
    paddingHorizontal: Spacing.three,
  },
  heading: {
    fontSize: 18,
    lineHeight: 23,
    fontWeight: '700',
    color: Colors.light.text,
  },
  viewMoreButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    minHeight: 34,
    paddingVertical: 4,
    paddingHorizontal: 2,
  },
  viewMoreText: {
    fontSize: 14,
    lineHeight: 19,
    fontWeight: '500',
    color: Colors.light.text,
  },
  grid: {
    paddingHorizontal: Spacing.three,
    gap: 9,
  },
  gridRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  gridItem: {
    flex: 1,
    minWidth: 0,
    alignItems: 'center',
    paddingVertical: 4,
    paddingHorizontal: 2,
    gap: 6,
  },
  gridSpacer: {
    flex: 1,
    minWidth: 0,
  },
  iconBox: {
    width: 60,
    height: 60,
    borderRadius: 16,
    backgroundColor: Colors.light.surface,
    borderWidth: 1,
    borderColor: Colors.light.border,
    alignItems: 'center',
    justifyContent: 'center',
    ...Platform.select({
      ios: {
        shadowColor: Colors.light.shadow,
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.05,
        shadowRadius: 6,
      },
      android: {
        elevation: 1.5,
      },
      web: {
        boxShadow: '0 2px 6px rgba(15, 23, 42, 0.05)',
      },
    }),
  },
  label: {
    fontSize: 12.5,
    lineHeight: 16.5,
    fontWeight: '500',
    color: Colors.light.text,
    textAlign: 'center',
  },
  sheet: {
    width: '100%',
    backgroundColor: Colors.light.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.two,
  },
  handle: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: Colors.light.primary,
    opacity: 0.75,
    marginBottom: Spacing.three,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: Spacing.three,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: Colors.light.border,
  },
  sheetTitle: {
    fontSize: 18.5,
    lineHeight: 24,
    fontWeight: '600',
    color: Colors.light.text,
  },
  closeButton: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: Colors.light.backgroundElement,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    paddingTop: Spacing.three,
    paddingBottom: Spacing.two,
    rowGap: 16,
    columnGap: '2.4%',
  },
  sheetItem: {
    alignItems: 'center',
    gap: 7,
  },
  sheetIconBox: {
    width: 60,
    height: 60,
    borderRadius: 16,
    backgroundColor: Colors.light.surface,
    borderWidth: 1,
    borderColor: Colors.light.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetLabel: {
    fontSize: 13.5,
    lineHeight: 18,
    fontWeight: '400',
    color: Colors.light.text,
    textAlign: 'center',
  },
  tilePressed: {
    opacity: 0.74,
    transform: [{ scale: 0.97 }],
  },
  pressed: {
    opacity: 0.72,
  },
});
