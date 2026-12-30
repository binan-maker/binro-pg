import { FileText, SquarePen, Trash2, Wallet, X } from 'lucide-react-native';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

import { WhatsAppLogo } from '@/components/home/whatsapp-logo';
import { SheetOverlayModal } from '@/components/ui/sheet-overlay-modal';
import { Colors, Spacing } from '@/constants/theme';
import { formatInrAmount } from '@/lib/room-form';
import type { MockFinancialRecord, MockTenant } from '@/types/home';

type TenantDueActionSheetProps = {
  visible: boolean;
  tenant: MockTenant;
  record: MockFinancialRecord | null;
  onClose: () => void;
  onRecordPayment: (record: MockFinancialRecord) => void;
  onViewDetails: (record: MockFinancialRecord) => void;
  onSendReminder: (record: MockFinancialRecord) => void;
  onEditDue: (record: MockFinancialRecord) => void;
  onDeleteDue: (record: MockFinancialRecord) => void;
};

/**
 * Due entry action bottom sheet matching Screenshot 3 with soft light-blue top wash,
 * prominent amount card, primary Record Payment CTA, and 2x2 action grid.
 */
export function TenantDueActionSheet({
  visible,
  tenant,
  record,
  onClose,
  onRecordPayment,
  onViewDetails,
  onSendReminder,
  onEditDue,
  onDeleteDue,
}: TenantDueActionSheetProps) {
  const insets = useSafeAreaInsets();
  const title = record?.category || record?.description || 'Due';

  return (
    <SheetOverlayModal
      visible={visible && record !== null}
      onRequestClose={onClose}
      backdropAccessibilityLabel="Close due options"
      sheetStyle={[
        styles.sheet,
        {
          paddingBottom: Math.max(insets.bottom, Spacing.three) + 6,
        },
      ]}>
      {/* Soft blue top gradient wash matching Screenshot 3 */}
      <View style={StyleSheet.absoluteFill} pointerEvents="none">
        <Svg width="100%" height="100%" preserveAspectRatio="none">
          <Defs>
            <LinearGradient id="tenantDueSheetGrad" x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor="#DCE9FD" stopOpacity="1" />
              <Stop offset="0.32" stopColor="#F2F7FF" stopOpacity="1" />
              <Stop offset="0.65" stopColor="#FFFFFF" stopOpacity="1" />
              <Stop offset="1" stopColor="#FFFFFF" stopOpacity="1" />
            </LinearGradient>
          </Defs>
          <Rect x="0" y="0" width="100%" height="100%" fill="url(#tenantDueSheetGrad)" />
        </Svg>
      </View>

      <View style={styles.handle} />

      <View style={styles.header}>
        <View style={styles.headerText}>
          <Text style={styles.title} numberOfLines={1}>
            {title}
          </Text>
          <Text style={styles.subtitle} numberOfLines={1}>
            {tenant.name} · Room {tenant.roomNumber}
          </Text>
        </View>
        <Pressable
          onPress={onClose}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel="Close due options"
          style={({ pressed }) => [styles.closeBtn, pressed && styles.pressed]}>
          <X size={17} color={Colors.light.text} strokeWidth={2.2} />
        </Pressable>
      </View>

      <View style={styles.amountCard}>
        <View style={styles.amountLeft}>
          <Text style={styles.amountLabel}>Amount due</Text>
          <Text style={styles.amountValue}>
            {record ? formatInrAmount(record.amount) : '₹0'}
          </Text>
        </View>
        <View style={styles.statusPill}>
          <Text style={styles.statusPillText}>Due</Text>
        </View>
      </View>

      <Pressable
        onPress={() => {
          if (record) onRecordPayment(record);
        }}
        accessibilityRole="button"
        accessibilityLabel="Record Payment"
        style={({ pressed }) => [styles.primaryBtn, pressed && styles.pressed]}>
        <Wallet size={19} color={Colors.light.surface} strokeWidth={2.1} />
        <Text style={styles.primaryBtnText}>Record Payment</Text>
      </Pressable>

      <View style={styles.grid}>
        <View style={styles.gridRow}>
          <Pressable
            onPress={() => {
              if (record) onViewDetails(record);
            }}
            accessibilityRole="button"
            accessibilityLabel="View Details"
            style={({ pressed }) => [styles.gridBtn, pressed && styles.pressed]}>
            <FileText size={18} color={Colors.light.primary} strokeWidth={2} />
            <Text style={styles.gridBtnText}>View Details</Text>
          </Pressable>

          <Pressable
            onPress={() => {
              if (record) onSendReminder(record);
            }}
            accessibilityRole="button"
            accessibilityLabel="Send Reminder"
            style={({ pressed }) => [styles.gridBtn, pressed && styles.pressed]}>
            <WhatsAppLogo size={20} />
            <Text style={styles.gridBtnText}>Send Reminder</Text>
          </Pressable>
        </View>

        <View style={styles.gridRow}>
          <Pressable
            onPress={() => {
              if (record) onEditDue(record);
            }}
            accessibilityRole="button"
            accessibilityLabel="Edit Due"
            style={({ pressed }) => [styles.gridBtn, pressed && styles.pressed]}>
            <SquarePen size={18} color={Colors.light.primary} strokeWidth={2} />
            <Text style={styles.gridBtnText}>Edit Due</Text>
          </Pressable>

          <Pressable
            onPress={() => {
              if (record) onDeleteDue(record);
            }}
            accessibilityRole="button"
            accessibilityLabel="Delete Due"
            style={({ pressed }) => [styles.gridBtn, styles.gridBtnDanger, pressed && styles.pressed]}>
            <Trash2 size={18} color={Colors.light.expenseText} strokeWidth={2} />
            <Text style={styles.gridBtnDangerText}>Delete Due</Text>
          </Pressable>
        </View>
      </View>
    </SheetOverlayModal>
  );
}

const styles = StyleSheet.create({
  sheet: {
    width: '100%',
    backgroundColor: Colors.light.surface,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingHorizontal: 18,
    paddingTop: 12,
    overflow: 'hidden',
    gap: 16,
  },
  handle: {
    alignSelf: 'center',
    width: 48,
    height: 4,
    borderRadius: 2,
    backgroundColor: Colors.light.primary,
    marginBottom: 4,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 12,
  },
  headerText: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  title: {
    fontSize: 18,
    lineHeight: 23,
    fontWeight: '600',
    color: Colors.light.text,
  },
  subtitle: {
    fontSize: 13,
    lineHeight: 18,
    color: Colors.light.textSecondary,
  },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 1.2,
    borderColor: Colors.light.text,
    backgroundColor: 'rgba(255, 255, 255, 0.72)',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  amountCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    backgroundColor: Colors.light.surface,
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: Colors.light.border,
    paddingHorizontal: 18,
    paddingVertical: 18,
  },
  amountLeft: {
    gap: 4,
  },
  amountLabel: {
    fontSize: 13,
    lineHeight: 17,
    color: Colors.light.textSecondary,
  },
  amountValue: {
    fontSize: 28,
    lineHeight: 34,
    fontWeight: '700',
    color: Colors.light.text,
    fontVariant: ['tabular-nums'],
  },
  statusPill: {
    backgroundColor: Colors.light.primaryMuted,
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 6,
  },
  statusPillText: {
    fontSize: 13,
    lineHeight: 16,
    fontWeight: '600',
    color: Colors.light.primary,
  },
  primaryBtn: {
    minHeight: 52,
    borderRadius: 14,
    backgroundColor: Colors.light.primary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 9,
  },
  primaryBtnText: {
    fontSize: 15.5,
    lineHeight: 20,
    fontWeight: '600',
    color: Colors.light.surface,
  },
  grid: {
    gap: 10,
  },
  gridRow: {
    flexDirection: 'row',
    gap: 10,
  },
  gridBtn: {
    flex: 1,
    minHeight: 48,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.light.border,
    backgroundColor: Colors.light.surface,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 10,
  },
  gridBtnDanger: {
    borderColor: Colors.light.expenseBorder,
    backgroundColor: '#FFF5F5',
  },
  gridBtnText: {
    fontSize: 13.5,
    lineHeight: 18,
    fontWeight: '500',
    color: Colors.light.text,
  },
  gridBtnDangerText: {
    fontSize: 13.5,
    lineHeight: 18,
    fontWeight: '500',
    color: Colors.light.expenseText,
  },
  pressed: {
    opacity: 0.78,
  },
});
