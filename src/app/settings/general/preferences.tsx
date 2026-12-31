import { useRouter } from 'expo-router';
import { ChevronDown, RotateCcw } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { FinanceFormScreenHeader } from '@/components/finance/finance-form-screen-header';
import { ProfileOptionSheet } from '@/components/settings/profile-option-sheet';
import { BrandedScreenBackground } from '@/components/ui/branded-screen-background';
import { BrandedBackground, Colors, MaxContentWidth, Spacing } from '@/constants/theme';
import { useOwnerProfileSettings } from '@/hooks/use-owner-profile-settings';
import {
  CURRENCY_DISPLAY_OPTIONS,
  REMINDER_LEAD_DAYS_OPTIONS,
  createDefaultAppPreferences,
  getOptionLabel,
} from '@/lib/support-constants';
import type { DefaultCurrencyDisplay, RentReminderLeadDays } from '@/types/profile-support';

type OpenPicker = null | 'leadDays' | 'currency';

export default function AppPreferencesScreen() {
  const router = useRouter();
  const { preferences, savePreferences } = useOwnerProfileSettings();
  const [openPicker, setOpenPicker] = useState<OpenPicker>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const updatePref = (
    patch: Parameters<typeof savePreferences>[0],
    message = 'Preference saved locally.'
  ) => {
    const ok = savePreferences(patch);
    setStatusMessage(ok ? message : 'Could not save preference.');
  };

  const handleReset = () => {
    const defaults = createDefaultAppPreferences();
    updatePref(
      {
        rentReminderAlerts: defaults.rentReminderAlerts,
        rentReminderLeadDays: defaults.rentReminderLeadDays,
        bookingStatusAlerts: defaults.bookingStatusAlerts,
        dueOverdueAlerts: defaults.dueOverdueAlerts,
        compactCardDensity: defaults.compactCardDensity,
        confirmBeforeDelete: defaults.confirmBeforeDelete,
        showQuickActionsOnHome: defaults.showQuickActionsOnHome,
        currencyDisplay: defaults.currencyDisplay,
      },
      'Preferences reset to defaults.'
    );
  };

  return (
    <SafeAreaView edges={['top', 'left', 'right', 'bottom']} style={styles.safeArea}>
      <BrandedScreenBackground gradientId="appPreferencesBgGrad" fadeHeight={220} />
      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}>
        <View style={styles.inner}>
          <FinanceFormScreenHeader
            title="App Preferences"
            subtitle="Saved locally for your account"
            onBack={() => router.back()}
          />

          <View style={styles.section}>
            <Text style={styles.sectionLabel}>Alerts & Reminders</Text>
            <View style={styles.card}>
              <ToggleRow
                title="Rent Reminder Alerts"
                subtitle="Show upcoming rent due reminders inside BinRo PG"
                value={preferences.rentReminderAlerts}
                onValueChange={(value) => updatePref({ rentReminderAlerts: value })}
                showDivider
              />

              <Pressable
                onPress={() => setOpenPicker('leadDays')}
                disabled={!preferences.rentReminderAlerts}
                accessibilityRole="button"
                accessibilityLabel="Reminder lead time"
                style={({ pressed }) => [
                  styles.selectRow,
                  styles.rowDivider,
                  !preferences.rentReminderAlerts && styles.rowDisabled,
                  pressed && styles.pressed,
                ]}>
                <View style={styles.rowText}>
                  <Text style={styles.rowTitle}>Reminder Timing</Text>
                  <Text style={styles.rowSubtitle}>
                    {getOptionLabel(
                      REMINDER_LEAD_DAYS_OPTIONS,
                      `${preferences.rentReminderLeadDays}` as `${RentReminderLeadDays}`
                    )}
                  </Text>
                </View>
                <ChevronDown size={18} color={Colors.light.textSecondary} strokeWidth={2} />
              </Pressable>

              <ToggleRow
                title="Booking Status Updates"
                subtitle="Highlight pending and reserved bed bookings"
                value={preferences.bookingStatusAlerts}
                onValueChange={(value) => updatePref({ bookingStatusAlerts: value })}
                showDivider
              />

              <ToggleRow
                title="Overdue Dues Highlights"
                subtitle="Emphasize overdue tenant balances in summaries"
                value={preferences.dueOverdueAlerts}
                onValueChange={(value) => updatePref({ dueOverdueAlerts: value })}
              />
            </View>
          </View>

          <View style={styles.section}>
            <Text style={styles.sectionLabel}>Display & Safety</Text>
            <View style={styles.card}>
              <Pressable
                onPress={() => setOpenPicker('currency')}
                accessibilityRole="button"
                accessibilityLabel="Currency display format"
                style={({ pressed }) => [
                  styles.selectRow,
                  styles.rowDivider,
                  pressed && styles.pressed,
                ]}>
                <View style={styles.rowText}>
                  <Text style={styles.rowTitle}>Currency Format</Text>
                  <Text style={styles.rowSubtitle}>
                    {getOptionLabel(CURRENCY_DISPLAY_OPTIONS, preferences.currencyDisplay)}
                  </Text>
                </View>
                <ChevronDown size={18} color={Colors.light.textSecondary} strokeWidth={2} />
              </Pressable>

              <ToggleRow
                title="Compact Card Density"
                subtitle="Use tighter padding for long tenant and ledger lists"
                value={preferences.compactCardDensity}
                onValueChange={(value) => updatePref({ compactCardDensity: value })}
                showDivider
              />

              <ToggleRow
                title="Show Home Quick Actions"
                subtitle="Keep quick shortcuts visible on the Home screen"
                value={preferences.showQuickActionsOnHome}
                onValueChange={(value) => updatePref({ showQuickActionsOnHome: value })}
                showDivider
              />

              <ToggleRow
                title="Confirm Before Delete"
                subtitle="Ask before removing entries or cancelling records"
                value={preferences.confirmBeforeDelete}
                onValueChange={(value) => updatePref({ confirmBeforeDelete: value })}
              />
            </View>
          </View>

          {statusMessage ? (
            <View style={styles.savedBanner}>
              <Text style={styles.savedText}>{statusMessage}</Text>
            </View>
          ) : null}

          <Pressable
            onPress={handleReset}
            accessibilityRole="button"
            accessibilityLabel="Reset preferences to defaults"
            style={({ pressed }) => [styles.resetBtn, pressed && styles.pressed]}>
            <RotateCcw size={16} color={Colors.light.primary} strokeWidth={2.1} />
            <Text style={styles.resetBtnText}>Reset to Defaults</Text>
          </Pressable>
        </View>
      </ScrollView>

      <ProfileOptionSheet
        visible={openPicker === 'leadDays'}
        title="Reminder Timing"
        options={REMINDER_LEAD_DAYS_OPTIONS}
        selectedValue={`${preferences.rentReminderLeadDays}` as `${RentReminderLeadDays}`}
        onSelect={(val) =>
          updatePref({ rentReminderLeadDays: Number(val) as RentReminderLeadDays })
        }
        onClose={() => setOpenPicker(null)}
      />

      <ProfileOptionSheet
        visible={openPicker === 'currency'}
        title="Currency Format"
        options={CURRENCY_DISPLAY_OPTIONS}
        selectedValue={preferences.currencyDisplay}
        onSelect={(val) => updatePref({ currencyDisplay: val as DefaultCurrencyDisplay })}
        onClose={() => setOpenPicker(null)}
      />
    </SafeAreaView>
  );
}

function ToggleRow({
  title,
  subtitle,
  value,
  onValueChange,
  showDivider = false,
}: {
  title: string;
  subtitle: string;
  value: boolean;
  onValueChange: (next: boolean) => void;
  showDivider?: boolean;
}) {
  return (
    <View style={[styles.toggleRow, showDivider && styles.rowDivider]}>
      <View style={styles.rowText}>
        <Text style={styles.rowTitle}>{title}</Text>
        <Text style={styles.rowSubtitle}>{subtitle}</Text>
      </View>
      <Switch
        value={value}
        onValueChange={onValueChange}
        trackColor={{ false: Colors.light.borderStrong, true: Colors.light.primaryLight }}
        thumbColor={value ? Colors.light.primary : Colors.light.surface}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: BrandedBackground.baseColor,
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    alignItems: 'center',
    paddingHorizontal: Spacing.three,
    paddingBottom: Spacing.five,
  },
  inner: {
    width: '100%',
    maxWidth: MaxContentWidth,
    gap: 18,
  },
  section: {
    gap: 8,
  },
  sectionLabel: {
    fontSize: 13.5,
    fontWeight: '600',
    color: Colors.light.textSecondary,
    paddingHorizontal: 2,
  },
  card: {
    backgroundColor: Colors.light.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.light.border,
    overflow: 'hidden',
  },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 14,
  },
  selectRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 14,
  },
  rowDivider: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: Colors.light.border,
  },
  rowDisabled: {
    opacity: 0.5,
  },
  rowText: {
    flex: 1,
    gap: 2,
  },
  rowTitle: {
    fontSize: 15,
    fontWeight: '600',
    color: Colors.light.text,
  },
  rowSubtitle: {
    fontSize: 12.5,
    lineHeight: 17,
    color: Colors.light.textMuted,
  },
  savedBanner: {
    backgroundColor: Colors.light.successMuted,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.light.successBorder,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  savedText: {
    fontSize: 13,
    fontWeight: '500',
    color: Colors.light.successText,
    textAlign: 'center',
  },
  resetBtn: {
    minHeight: 46,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.light.primaryBorder,
    backgroundColor: Colors.light.surface,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  resetBtnText: {
    fontSize: 14,
    fontWeight: '600',
    color: Colors.light.primary,
  },
  pressed: {
    opacity: 0.72,
  },
});
