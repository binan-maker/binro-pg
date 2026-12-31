import { ArrowLeftRight, X } from 'lucide-react-native';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { TenantAvatar } from '@/components/tenants/tenant-avatar';
import { SheetOverlayModal } from '@/components/ui/sheet-overlay-modal';
import { BrandedBackground, Colors, Spacing } from '@/constants/theme';
import { formatInrAmount } from '@/lib/room-form';
import type { MockTenant } from '@/types/home';
import { formatShortDate } from '@/utils/finance';
import type { DepositHistoryEntry } from '@/utils/tenant-details';

type DepositAdjustmentDetailsSheetProps = {
  visible: boolean;
  tenant: MockTenant;
  propertyName: string;
  entry: DepositHistoryEntry | null;
  onClose: () => void;
};

export function DepositAdjustmentDetailsSheet({
  visible,
  tenant,
  propertyName,
  entry,
  onClose,
}: DepositAdjustmentDetailsSheetProps) {
  const insets = useSafeAreaInsets();

  if (!entry) return null;

  const rows: { label: string; value: string; avatar?: boolean }[] = [
    { label: 'Tenant', value: tenant.name, avatar: true },
    { label: 'Room', value: tenant.roomNumber || '—' },
    { label: 'Property', value: propertyName || '—' },
    { label: 'Adjusted against', value: entry.relatedDueLabel || entry.category || 'Due' },
    {
      label: 'Date',
      value: entry.date ? formatShortDate(entry.date) : 'Not recorded',
    },
    {
      label: 'Held after adjustment',
      value: formatInrAmount(entry.heldBalanceAfter),
    },
  ];

  if (typeof entry.remainingDueAfter === 'number') {
    rows.push({
      label: 'Remaining due after',
      value: formatInrAmount(entry.remainingDueAfter),
    });
  }
  if (entry.recordedBy) {
    rows.push({ label: 'Adjusted by', value: entry.recordedBy });
  }
  if (entry.description) {
    rows.push({ label: 'Reason', value: entry.description });
  }

  return (
    <SheetOverlayModal
      visible={visible}
      onRequestClose={onClose}
      backdropAccessibilityLabel="Close adjustment details"
      sheetStyle={[
        styles.sheet,
        { paddingBottom: Math.max(insets.bottom, Spacing.three) + 8 },
      ]}>
      <View style={styles.handle} />

      <View style={styles.header}>
        <Text style={styles.title}>Adjustment Details</Text>
        <Pressable
          onPress={onClose}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel="Close Adjustment Details"
          style={({ pressed }) => [styles.closeBtn, pressed && styles.pressed]}>
          <X size={16} color={Colors.light.text} strokeWidth={2.2} />
        </Pressable>
      </View>

      <View style={styles.summaryCard}>
        <View style={styles.iconCircle}>
          <ArrowLeftRight size={20} color="#D97706" strokeWidth={2.1} />
        </View>
        <View style={styles.summaryText}>
          <Text style={styles.summaryLabel}>Security deposit adjusted</Text>
          <Text style={styles.summaryAmount}>−{formatInrAmount(entry.amount)}</Text>
        </View>
      </View>

      <View style={styles.detailsCard}>
        <Text style={styles.detailsHeading}>DETAILS</Text>
        {rows.map((row, index) => (
          <View key={row.label}>
            {index > 0 ? <View style={styles.rowDivider} /> : null}
            <View style={styles.row}>
              <Text style={styles.rowLabel}>{row.label}</Text>
              <View style={styles.rowValueWrap}>
                {row.avatar ? (
                  <TenantAvatar name={tenant.name} avatarUri={tenant.avatarUri} size={22} />
                ) : null}
                <Text style={styles.rowValue} numberOfLines={2}>
                  {row.value}
                </Text>
              </View>
            </View>
          </View>
        ))}
      </View>
    </SheetOverlayModal>
  );
}

const styles = StyleSheet.create({
  sheet: {
    width: '100%',
    backgroundColor: BrandedBackground.baseColor,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingHorizontal: 18,
    paddingTop: 12,
    gap: 14,
  },
  handle: {
    alignSelf: 'center',
    width: 48,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#3B82F6',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  title: {
    fontSize: 18.5,
    fontWeight: '700',
    color: Colors.light.text,
  },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 1.4,
    borderColor: Colors.light.text,
    alignItems: 'center',
    justifyContent: 'center',
  },
  summaryCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: Colors.light.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.light.outline,
    padding: 16,
  },
  iconCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#FEF7E0',
    alignItems: 'center',
    justifyContent: 'center',
  },
  summaryText: {
    flex: 1,
    gap: 2,
  },
  summaryLabel: {
    fontSize: 13,
    color: Colors.light.textSecondary,
  },
  summaryAmount: {
    fontSize: 22,
    fontWeight: '700',
    color: '#D97706',
    fontVariant: ['tabular-nums'],
  },
  detailsCard: {
    backgroundColor: Colors.light.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.light.outline,
    padding: 16,
    gap: 10,
  },
  detailsHeading: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.6,
    color: Colors.light.primary,
    marginBottom: 2,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingVertical: 6,
  },
  rowDivider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: Colors.light.border,
  },
  rowLabel: {
    fontSize: 13.5,
    color: Colors.light.textSecondary,
    flexShrink: 0,
  },
  rowValueWrap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 7,
  },
  rowValue: {
    fontSize: 14,
    fontWeight: '600',
    color: Colors.light.text,
    textAlign: 'right',
    flexShrink: 1,
    fontVariant: ['tabular-nums'],
  },
  pressed: {
    opacity: 0.76,
  },
});
