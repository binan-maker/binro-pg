import { BellRing, ChevronRight, X } from 'lucide-react-native';
import { useState } from 'react';
import {
    Linking,
    Platform,
    Pressable,
    ScrollView,
    StyleSheet,
    Text,
    useWindowDimensions,
    View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { ActionNotice } from '@/components/home/action-notice-modal';
import { WhatsAppLogo } from '@/components/home/whatsapp-logo';
import { SheetOverlayModal } from '@/components/ui/sheet-overlay-modal';
import { Colors, Spacing, SurfaceOutline, Typography } from '@/constants/theme';
import type { QuickViewData, QuickViewUnpaidTenant } from '@/types/home';
import { formatINR, formatShortDate } from '@/utils/finance';
import { buildWhatsAppPaymentReminderUrl } from '@/utils/tenant-details';

const QUICK_VIEW_UNPAID_RED = '#D14348';

type QuickViewProps = {
  data: QuickViewData;
  onViewDues: () => void;
  onNotice: (notice: ActionNotice) => void;
};

export function QuickView({ data, onViewDues, onNotice }: QuickViewProps) {
  const { height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [sheetVisible, setSheetVisible] = useState(false);

  const hasUnpaid = data.unpaidCount > 0;
  const sheetMaxHeight = Math.max(320, Math.round(height * 0.68));

  const handleSendReminder = async (tenant: QuickViewUnpaidTenant) => {
    const categoryLabel =
      tenant.categories.length > 0 ? tenant.categories.join(', ') : 'Rent';
    const url = buildWhatsAppPaymentReminderUrl({
      phone: tenant.phone,
      tenantName: tenant.tenantName,
      category: categoryLabel,
      amountFormatted: formatINR(tenant.totalAmount),
      dueTo: tenant.earliestDueTo,
      propertyName: tenant.propertyName,
    });

    if (!url) {
      onNotice({
        title: 'Phone Number Needed',
        message: `Add a valid mobile number for ${tenant.tenantName} to send a WhatsApp payment reminder.`,
      });
      return;
    }

    try {
      await Linking.openURL(url);
    } catch {
      onNotice({
        title: 'WhatsApp Unavailable',
        message: 'WhatsApp could not be opened on this device.',
      });
    }
  };

  return (
    <View style={styles.section}>
      <View style={styles.headerRow}>
        <Text style={styles.heading}>Quick View</Text>
      </View>

      <View style={styles.card}>
        <View style={styles.column}>
          <View style={styles.metricGroup}>
            <Text style={styles.paidTitle}>Paid</Text>
            <Text style={styles.paidCount}>{data.paidCount}</Text>
            <Text style={styles.unitLabel}>Tenants</Text>
          </View>

          <View style={styles.bottomSlot}>
            <Text style={styles.onTimeText} numberOfLines={1}>
              On-time: {data.onTimeCount}
            </Text>
          </View>
        </View>

        <View style={styles.divider} />

        <View style={styles.column}>
          <View style={styles.metricGroup}>
            <Text style={styles.unpaidTitle}>Unpaid</Text>
            <Text style={styles.unpaidCount}>{data.unpaidCount}</Text>
            <Text style={styles.unitLabel}>Tenants</Text>
          </View>

          <View style={styles.bottomSlot}>
            <Pressable
              disabled={!hasUnpaid}
              onPress={() => setSheetVisible(true)}
              accessibilityRole="button"
              accessibilityLabel="Remind unpaid tenants to pay"
              accessibilityState={{ disabled: !hasUnpaid }}
              style={({ pressed }) => [
                styles.remindButton,
                !hasUnpaid && styles.remindButtonDisabled,
                pressed && hasUnpaid && styles.remindButtonPressed,
              ]}>
              <BellRing size={14} color="#000000" strokeWidth={1.6} />
              <Text style={styles.remindButtonText} numberOfLines={1}>
                Remind to Pay
              </Text>
            </Pressable>
          </View>
        </View>
      </View>

      <SheetOverlayModal
        visible={sheetVisible}
        onRequestClose={() => setSheetVisible(false)}
        backdropAccessibilityLabel="Close Remind to Pay sheet"
        sheetStyle={[
          styles.sheet,
          {
            maxHeight: sheetMaxHeight,
            paddingBottom: Math.max(insets.bottom, Spacing.four),
          },
        ]}>
        <View style={styles.handle} />

        <View style={styles.sheetHeader}>
          <View style={styles.sheetHeaderText}>
            <Text style={styles.sheetTitle}>Remind to Pay</Text>
            <Text style={styles.sheetSubtitle}>
              {data.unpaidCount === 1
                ? '1 tenant with pending dues this month'
                : `${data.unpaidCount} tenants with pending dues this month`}
            </Text>
          </View>
          <Pressable
            onPress={() => setSheetVisible(false)}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel="Close Remind to Pay sheet"
            style={({ pressed }) => [styles.closeButton, pressed && styles.pressed]}>
            <X size={17} color={Colors.light.textSecondary} strokeWidth={1.8} />
          </Pressable>
        </View>

        <ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.sheetList}>
          {data.unpaidTenants.map((tenant) => (
            <View key={tenant.tenantId} style={styles.tenantRow}>
              <View style={styles.tenantInfo}>
                <Text style={styles.tenantName} numberOfLines={1}>
                  {tenant.tenantName}
                </Text>
                <Text style={styles.tenantMeta} numberOfLines={1}>
                  Room {tenant.roomNumber} · {tenant.bedLabel}
                  {tenant.earliestDueTo
                    ? ` · Due ${formatShortDate(tenant.earliestDueTo)}`
                    : ''}
                </Text>
                <Text style={styles.tenantAmount}>{formatINR(tenant.totalAmount)}</Text>
              </View>

              <Pressable
                onPress={() => handleSendReminder(tenant)}
                accessibilityRole="button"
                accessibilityLabel={`Send WhatsApp payment reminder to ${tenant.tenantName}`}
                style={({ pressed }) => [
                  styles.whatsappRemindButton,
                  pressed && styles.pressed,
                ]}>
                <WhatsAppLogo size={17} variant="solid" />
                <Text style={styles.whatsappRemindText}>Remind</Text>
              </Pressable>
            </View>
          ))}
        </ScrollView>

        <Pressable
          onPress={() => {
            setSheetVisible(false);
            onViewDues();
          }}
          accessibilityRole="button"
          accessibilityLabel="View all dues in Finance"
          style={({ pressed }) => [styles.viewAllDuesButton, pressed && styles.pressed]}>
          <Text style={styles.viewAllDuesText}>View All Dues in Finance</Text>
          <ChevronRight size={16} color={Colors.light.primary} strokeWidth={2} />
        </Pressable>
      </SheetOverlayModal>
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
  card: {
    flexDirection: 'row',
    alignItems: 'stretch',
    marginHorizontal: Spacing.three,
    backgroundColor: Colors.light.surface,
    borderRadius: 14,
    ...SurfaceOutline,
    paddingHorizontal: 14,
    paddingVertical: 16,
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
  column: {
    flex: 1,
    minWidth: 0,
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingHorizontal: 6,
  },
  metricGroup: {
    alignItems: 'center',
    gap: 2,
  },
  paidTitle: {
    fontSize: 14.5,
    lineHeight: 20,
    fontWeight: '400',
    color: '#000000',
  },
  unpaidTitle: {
    fontSize: 14.5,
    lineHeight: 20,
    fontWeight: '400',
    color: '#000000',
  },
  paidCount: {
    fontSize: 18,
    lineHeight: 21,
    fontWeight: '400',
    color: '#000000',
    fontVariant: ['tabular-nums'],
    includeFontPadding: false,
    textAlign: 'center',
  },
  unpaidCount: {
    fontSize: 18,
    lineHeight: 21,
    fontWeight: '400',
    color: QUICK_VIEW_UNPAID_RED,
    fontVariant: ['tabular-nums'],
    includeFontPadding: false,
    textAlign: 'center',
  },
  unitLabel: {
    fontSize: 13,
    lineHeight: 17,
    fontWeight: '400',
    color: Colors.light.textSecondary,
  },
  divider: {
    width: 1,
    height: 76,
    alignSelf: 'center',
    backgroundColor: Colors.light.border,
  },
  bottomSlot: {
    minHeight: 34,
    alignItems: 'center',
    justifyContent: 'center',
  },
  onTimeText: {
    fontSize: 12.5,
    lineHeight: 17,
    fontWeight: '400',
    color: '#000000',
    fontVariant: ['tabular-nums'],
  },
  remindButton: {
    flexDirection: 'row',
    minHeight: 34,
    paddingHorizontal: 12,
    paddingVertical: 7,
    gap: 5,
    borderRadius: 10,
    backgroundColor: '#FFFFFF',
    ...SurfaceOutline,
    alignItems: 'center',
    justifyContent: 'center',
  },
  remindButtonDisabled: {
    opacity: 0.45,
  },
  remindButtonPressed: {
    opacity: 0.85,
    transform: [{ scale: 0.98 }],
  },
  remindButtonText: {
    fontSize: 12.5,
    lineHeight: 17,
    fontWeight: '400',
    color: '#000000',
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
    gap: Spacing.two,
    paddingBottom: Spacing.three,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: Colors.light.border,
  },
  sheetHeaderText: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  sheetTitle: {
    ...Typography.sectionHeading,
    color: Colors.light.text,
  },
  sheetSubtitle: {
    fontSize: 12.5,
    lineHeight: 17,
    color: Colors.light.textSecondary,
  },
  closeButton: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: Colors.light.backgroundElement,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetList: {
    paddingVertical: Spacing.two,
    gap: 10,
  },
  tenantRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingHorizontal: 12,
    paddingVertical: 11,
    borderRadius: 12,
    backgroundColor: Colors.light.surface,
    borderWidth: 1,
    borderColor: Colors.light.border,
  },
  tenantInfo: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  tenantName: {
    fontSize: 14.5,
    lineHeight: 19,
    fontWeight: '500',
    color: Colors.light.text,
  },
  tenantMeta: {
    fontSize: 12,
    lineHeight: 16,
    color: Colors.light.textSecondary,
  },
  tenantAmount: {
    fontSize: 13.5,
    lineHeight: 18,
    fontWeight: '500',
    color: QUICK_VIEW_UNPAID_RED,
    fontVariant: ['tabular-nums'],
    marginTop: 1,
  },
  whatsappRemindButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 9,
    backgroundColor: Colors.light.successMuted,
    borderWidth: 1,
    borderColor: Colors.light.successBorder,
    flexShrink: 0,
  },
  whatsappRemindText: {
    fontSize: 12.5,
    lineHeight: 17,
    fontWeight: '500',
    color: Colors.light.successText,
  },
  viewAllDuesButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingVertical: 12,
    marginTop: 4,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: Colors.light.border,
  },
  viewAllDuesText: {
    fontSize: 13.5,
    lineHeight: 18,
    fontWeight: '500',
    color: Colors.light.primary,
  },
  pressed: {
    opacity: 0.75,
  },
});
