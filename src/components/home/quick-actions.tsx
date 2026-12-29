import {
  ArrowUpRight,
  BanknoteArrowUp,
  Building2,
  ChevronRight,
  Contact,
  CreditCard,
  FilePlus2,
  FileText,
  Handshake,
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
  Modal,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Colors, Spacing } from '@/constants/theme';

export type QuickActionId =
  | 'add-tenant'
  | 'record-payment'
  | 'add-dues'
  | 'add-staff'
  | 'view-dues'
  | 'add-expense'
  | 'agreements'
  | 'view-collection'
  | 'view-expenses'
  | 'settlement'
  | 'invite-staff'
  | 'contacts'
  | 'property-details';

type QuickActionItem = {
  id: QuickActionId;
  label: string;
  icon: LucideIcon;
  tone: 'primary' | 'due' | 'expense';
};

const QUICK_ACTIONS: readonly QuickActionItem[] = [
  { id: 'add-tenant', label: 'Add Tenant', icon: UserPlus, tone: 'primary' },
  { id: 'record-payment', label: 'Record Payment', icon: CreditCard, tone: 'primary' },
  { id: 'add-dues', label: 'Add Dues', icon: FilePlus2, tone: 'due' },
  { id: 'add-staff', label: 'Add Staff', icon: UserRoundPlus, tone: 'primary' },
  { id: 'view-dues', label: 'View Dues', icon: ReceiptIndianRupee, tone: 'due' },
  { id: 'add-expense', label: 'Add Expense', icon: ArrowUpRight, tone: 'expense' },
  { id: 'agreements', label: 'Agreements', icon: FileText, tone: 'primary' },
  { id: 'view-collection', label: 'View Collection', icon: Wallet, tone: 'primary' },
  { id: 'view-expenses', label: 'View Expenses', icon: BanknoteArrowUp, tone: 'expense' },
  { id: 'settlement', label: 'Settlement', icon: Handshake, tone: 'primary' },
  { id: 'invite-staff', label: 'Invite Staff', icon: MailPlus, tone: 'primary' },
  { id: 'contacts', label: 'Contacts', icon: Contact, tone: 'primary' },
  { id: 'property-details', label: 'Property Details', icon: Building2, tone: 'primary' },
];

const DOT_COUNT = 3;

type QuickActionsProps = {
  onPressAction: (actionId: QuickActionId, label: string) => void;
};

export function QuickActions({ onPressAction }: QuickActionsProps) {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [sheetVisible, setSheetVisible] = useState(false);
  const [activeDot, setActiveDot] = useState(0);

  const sheetColumns = width < 360 ? 3 : 4;
  const sheetTileWidth = sheetColumns === 3 ? '31.5%' : '23.2%';
  const sheetMaxHeight = Math.max(400, Math.round(height * 0.72));

  const handleScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { contentOffset, contentSize, layoutMeasurement } = event.nativeEvent;
    const scrollable = contentSize.width - layoutMeasurement.width;
    if (scrollable <= 0) {
      setActiveDot(0);
      return;
    }
    const progress = Math.min(1, Math.max(0, contentOffset.x / scrollable));
    const nextDot = Math.round(progress * (DOT_COUNT - 1));
    if (nextDot !== activeDot) {
      setActiveDot(nextDot);
    }
  };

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
          <ChevronRight size={16} color={Colors.light.primary} strokeWidth={2} />
        </Pressable>
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        onScroll={handleScroll}
        scrollEventThrottle={32}
        contentContainerStyle={styles.carouselContent}>
        {QUICK_ACTIONS.map((action) => {
          const IconComponent = action.icon;
          const colors = getActionTone(action.tone);

          return (
            <Pressable
              key={action.id}
              onPress={() => onPressAction(action.id, action.label)}
              accessibilityRole="button"
              accessibilityLabel={action.label}
              style={({ pressed }) => [styles.carouselItem, pressed && styles.tilePressed]}>
              <View
                style={[
                  styles.iconBox,
                  action.tone !== 'primary' && {
                    backgroundColor: colors.muted,
                    borderColor: action.tone === 'due' ? Colors.light.dueBorder : Colors.light.expenseBorder,
                  },
                ]}>
                <IconComponent size={23} color={colors.accent} strokeWidth={1.75} />
              </View>
              <Text style={styles.label} numberOfLines={2}>
                {action.label}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      <View style={styles.dotsRow} accessibilityElementsHidden importantForAccessibility="no">
        {Array.from({ length: DOT_COUNT }).map((_, index) => {
          const active = index === activeDot;
          return <View key={index} style={[styles.dot, active && styles.dotActive]} />;
        })}
      </View>

      <Modal
        visible={sheetVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setSheetVisible(false)}>
        <View style={styles.backdrop}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => setSheetVisible(false)}
            accessibilityLabel="Close All Quick Actions sheet"
          />

          <View
            style={[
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
                    <View
                      style={[
                        styles.sheetIconBox,
                        action.tone !== 'primary' && {
                          backgroundColor: colors.muted,
                          borderColor: action.tone === 'due' ? Colors.light.dueBorder : Colors.light.expenseBorder,
                        },
                      ]}>
                      <IconComponent size={23} color={colors.accent} strokeWidth={1.75} />
                    </View>
                    <Text style={styles.sheetLabel} numberOfLines={2}>
                      {action.label}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </View>
  );
}

function getActionTone(tone: QuickActionItem['tone']) {
  if (tone === 'due') {
    return { accent: Colors.light.due, muted: Colors.light.dueMuted };
  }
  if (tone === 'expense') {
    return { accent: Colors.light.expense, muted: Colors.light.expenseMuted };
  }
  return { accent: Colors.light.primary, muted: Colors.light.primaryMuted };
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
    fontSize: 18.5,
    lineHeight: 24,
    fontWeight: '600',
    color: Colors.light.text,
  },
  viewMoreButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    minHeight: 36,
    paddingVertical: 4,
    paddingHorizontal: 4,
  },
  viewMoreText: {
    fontSize: 14,
    lineHeight: 19,
    fontWeight: '500',
    color: Colors.light.primary,
  },
  carouselContent: {
    paddingHorizontal: Spacing.three,
    gap: 12,
  },
  carouselItem: {
    width: 80,
    alignItems: 'center',
    gap: 6,
  },
  iconBox: {
    width: 56,
    height: 56,
    borderRadius: 16,
    backgroundColor: Colors.light.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: Colors.light.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: {
    fontSize: 13.5,
    lineHeight: 18,
    fontWeight: '400',
    color: Colors.light.text,
    textAlign: 'center',
  },
  dotsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingTop: 2,
  },
  dot: {
    width: 6,
    height: 5,
    borderRadius: 3,
    backgroundColor: Colors.light.border,
  },
  dotActive: {
    width: 18,
    backgroundColor: Colors.light.primary,
  },
  backdrop: {
    flex: 1,
    backgroundColor: Colors.light.scrim,
    justifyContent: 'flex-end',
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
    width: 56,
    height: 56,
    borderRadius: 16,
    backgroundColor: Colors.light.surface,
    borderWidth: StyleSheet.hairlineWidth,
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
