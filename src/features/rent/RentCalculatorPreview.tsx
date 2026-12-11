import { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { FoundationBanner } from '@/components/layout';
import {
  AppButton,
  AppInput,
  AppText,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  ListRow,
  SectionHeader,
  StatusBadge,
  SurfaceCard,
} from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useResponsiveLayout } from '@/hooks/use-responsive-layout';
import type { SemanticTone, UserRole } from '@/types/common';
import { formatIsoDateToIndian, formatPaiseInr } from '@/utils/format';

import {
  addRentTermToAgreement,
  applyStayCloseToAgreements,
  createDraftRentAgreement,
  getRentPermissions,
  parseRupeesInputToPaise,
  previewAgreementRentSchedule,
  transitionRentAgreementStatus,
} from './index';
import {
  type BillingCycle,
  type RentAgreement,
  type RentAgreementStatus,
  RentCalculationError,
} from './types';

type PendingDialogAction = 'activate' | 'end' | 'cancel' | 'stay_close' | null;

interface PresetScenario {
  id: string;
  label: string;
  subtitle: string;
  agreement: RentAgreement;
  throughDateExclusive: string;
}

const PRESET_SCENARIOS: readonly PresetScenario[] = [
  {
    id: 'mid-month-hike',
    label: 'Mid-Month + Hike',
    subtitle: 'Jan 15 check-in, ₹12,000 → ₹13,500 on Feb 15',
    throughDateExclusive: '2026-04-01',
    agreement: {
      id: 'agr-preset-1',
      propertyId: 'prop-demo-1',
      tenantId: 'ten-demo-1',
      stayId: 'stay-demo-1',
      agreementNumber: 'AGR-JAN15-01',
      billingCycle: 'monthly',
      startDate: '2026-01-15',
      endDate: null,
      dueDay: 5,
      status: 'active',
      notes: 'First partial month due on check-in; subsequent months due on 5th',
      terms: [
        { id: 't1', effectiveFrom: '2026-01-15', rentAmountPaise: 1_200_000 },
        { id: 't2', effectiveFrom: '2026-02-15', rentAmountPaise: 1_350_000 },
      ],
    },
  },
  {
    id: 'leap-feb-clamping',
    label: 'Leap Feb + Day 31',
    subtitle: 'Feb 2024 (29 days) with dueDay 31 clamped to 29',
    throughDateExclusive: '2024-05-01',
    agreement: {
      id: 'agr-preset-2',
      propertyId: 'prop-demo-1',
      tenantId: 'ten-demo-2',
      stayId: 'stay-demo-2',
      agreementNumber: 'AGR-LEAP-29',
      billingCycle: 'monthly',
      startDate: '2024-02-01',
      endDate: null,
      dueDay: 31,
      status: 'active',
      notes: 'Due day 31 clamps to Feb 29 (leap) and Apr 30',
      terms: [{ id: 't1', effectiveFrom: '2024-02-01', rentAmountPaise: 1_400_000 }],
    },
  },
  {
    id: 'daily-stay',
    label: 'Daily + Rate Change',
    subtitle: 'Mar 10–14 (4 nights), ₹450 → ₹550/day',
    throughDateExclusive: '2026-03-20',
    agreement: {
      id: 'agr-preset-3',
      propertyId: 'prop-demo-1',
      tenantId: 'ten-demo-3',
      stayId: 'stay-demo-3',
      agreementNumber: 'AGR-DAILY-03',
      billingCycle: 'daily',
      startDate: '2026-03-10',
      endDate: '2026-03-14',
      dueDay: 1,
      status: 'ended',
      notes: 'Exclusive checkout Mar 14 = 4 chargeable nights',
      terms: [
        { id: 't1', effectiveFrom: '2026-03-10', rentAmountPaise: 45_000 },
        { id: 't2', effectiveFrom: '2026-03-12', rentAmountPaise: 55_000 },
      ],
    },
  },
  {
    id: 'same-day-zero',
    label: 'Same-Day Exit (₹0)',
    subtitle: 'Check-in and check-out on May 12 = 0 days, ₹0',
    throughDateExclusive: '2026-06-01',
    agreement: {
      id: 'agr-preset-4',
      propertyId: 'prop-demo-1',
      tenantId: 'ten-demo-4',
      stayId: 'stay-demo-4',
      agreementNumber: 'AGR-SAME-00',
      billingCycle: 'monthly',
      startDate: '2026-05-12',
      endDate: '2026-05-12',
      dueDay: 1,
      status: 'ended',
      notes: 'Same-day check-in and checkout yields 0 chargeable days and ₹0',
      terms: [{ id: 't1', effectiveFrom: '2026-05-12', rentAmountPaise: 1_000_000 }],
    },
  },
];

function statusTone(status: RentAgreementStatus): SemanticTone {
  switch (status) {
    case 'active':
      return 'success';
    case 'draft':
      return 'info';
    case 'ended':
      return 'neutral';
    case 'cancelled':
      return 'warning';
  }
}

export interface RentCalculatorPreviewProps {
  actualRole?: UserRole | null;
}

export function RentCalculatorPreview({
  actualRole,
}: RentCalculatorPreviewProps = {}) {
  const layout = useResponsiveLayout();
  const initialPreset = PRESET_SCENARIOS[0];
  const isLockedToWarden = actualRole === 'warden';

  const [role, setRole] = useState<UserRole>(actualRole ?? 'owner');
  const effectiveRole: UserRole = isLockedToWarden ? 'warden' : role;
  const [agreement, setAgreement] = useState<RentAgreement>(initialPreset.agreement);
  const [throughDateInput, setThroughDateInput] = useState(initialPreset.throughDateExclusive);

  // Draft / configuration inputs (owner-only)
  const [draftCycle, setDraftCycle] = useState<BillingCycle>('monthly');
  const [draftStartDate, setDraftStartDate] = useState('2026-05-01');
  const [draftEndDate, setDraftEndDate] = useState('');
  const [draftDueDay, setDraftDueDay] = useState('5');
  const [draftRentRupees, setDraftRentRupees] = useState('12000');

  // Versioned rent term addition inputs
  const [newTermDate, setNewTermDate] = useState('2026-03-16');
  const [newTermRupees, setNewTermRupees] = useState('14000');

  // Action end/checkout date input + confirm dialog state
  const [actionEndDate, setActionEndDate] = useState('2026-03-20');
  const [pendingAction, setPendingAction] = useState<PendingDialogAction>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);

  const permissions = useMemo(
    () => getRentPermissions(effectiveRole, agreement),
    [effectiveRole, agreement]
  );

  const scheduleResult = useMemo(() => {
    try {
      const schedule = previewAgreementRentSchedule({
        agreement,
        throughDateExclusive: throughDateInput.trim(),
      });
      return { schedule, error: null as string | null };
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Unable to calculate rent schedule.';
      return { schedule: null, error: message };
    }
  }, [agreement, throughDateInput]);

  const loadPreset = (preset: PresetScenario) => {
    setAgreement(preset.agreement);
    setThroughDateInput(preset.throughDateExclusive);
    setActionError(null);
    setActionNotice(`Loaded "${preset.label}" scenario locally.`);
  };

  const handleCreateDraft = () => {
    setActionError(null);
    setActionNotice(null);

    try {
      const parsedDueDay = Number(draftDueDay.trim());
      const initialPaise = parseRupeesInputToPaise(draftRentRupees);
      const trimmedEnd = draftEndDate.trim();
      const nextId = `agr-draft-${Date.now()}`;

      const created = createDraftRentAgreement({
        role: effectiveRole,
        id: nextId,
        propertyId: 'prop-demo-1',
        tenantId: 'ten-demo-local',
        stayId: 'stay-demo-local',
        billingCycle: draftCycle,
        startDate: draftStartDate.trim(),
        endDate: trimmedEnd ? trimmedEnd : null,
        dueDay: parsedDueDay,
        initialRentAmountPaise: initialPaise,
        stayCheckInDate: draftStartDate.trim(),
        stayCheckOutDate: trimmedEnd ? trimmedEnd : null,
      });

      setAgreement(created);
      setNewTermDate(created.startDate);
      setActionNotice(`Created draft ${created.agreementNumber} locally.`);
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Could not create draft.');
    }
  };

  const handleAddTerm = () => {
    setActionError(null);
    setActionNotice(null);

    try {
      const rentAmountPaise = parseRupeesInputToPaise(newTermRupees);
      const updated = addRentTermToAgreement({
        role: effectiveRole,
        agreement,
        term: {
          id: `term-${agreement.terms.length + 1}-${Date.now()}`,
          propertyId: agreement.propertyId,
          agreementId: agreement.id,
          effectiveFrom: newTermDate.trim(),
          rentAmountPaise,
        },
      });
      setAgreement(updated);
      setActionNotice(
        `Added rent term ${formatPaiseInr(rentAmountPaise)} effective ${formatIsoDateToIndian(newTermDate.trim())}.`,
      );
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Could not add rent term.');
    }
  };

  const handleConfirmLifecycleAction = () => {
    const action = pendingAction;
    setPendingAction(null);
    if (!action) return;

    setActionError(null);
    setActionNotice(null);

    try {
      if (action === 'activate') {
        const next = transitionRentAgreementStatus({
          role: effectiveRole,
          agreement,
          nextStatus: 'active',
          stayStatus: 'active',
        });
        setAgreement(next);
        setActionNotice(`Activated ${next.agreementNumber}. Historical terms are now locked.`);
      } else if (action === 'cancel') {
        const next = transitionRentAgreementStatus({
          role: effectiveRole,
          agreement,
          nextStatus: 'cancelled',
        });
        setAgreement(next);
        setActionNotice(`Cancelled draft ${next.agreementNumber}.`);
      } else if (action === 'end') {
        const next = transitionRentAgreementStatus({
          role: effectiveRole,
          agreement,
          nextStatus: 'ended',
          endDate: actionEndDate.trim(),
        });
        setAgreement(next);
        setActionNotice(
          `Ended ${next.agreementNumber} effective ${formatIsoDateToIndian(actionEndDate.trim())} (exclusive).`,
        );
      } else if (action === 'stay_close') {
        const [closed] = applyStayCloseToAgreements(
          [agreement],
          agreement.stayId,
          actionEndDate.trim(),
        );
        setAgreement(closed);
        setActionNotice(
          `Simulated stay checkout/transfer on ${formatIsoDateToIndian(actionEndDate.trim())}: agreement stopped cleanly with zero silent cloning.`,
        );
      }
    } catch (error) {
      const message =
        error instanceof RentCalculationError || error instanceof Error
          ? error.message
          : 'Lifecycle transition failed.';
      setActionError(message);
    }
  };

  return (
    <View style={styles.root}>
      <FoundationBanner message="Local calculator preview only — no property records or payments are modified. Figures shown represent calculated rent due only." />

      <SectionHeader
        title="Role Access Preview"
        subtitle="Owners manage agreements and terms; wardens have read-only visibility"
      />
      <SurfaceCard>
        <View style={styles.rowBetween}>
          <View style={styles.flexText}>
            <AppText variant="subheading" color="textPrimary">
              {isLockedToWarden ? 'Verified Role: Warden' : 'Active Preview Role'}
            </AppText>
            <AppText variant="caption" color="textSecondary">
              {effectiveRole === 'owner'
                ? 'Owner: may create drafts, add versioned terms, activate, end, or cancel'
                : 'Warden: read-only access to agreement terms and rent schedule'}
            </AppText>
          </View>
          <StatusBadge
            label={effectiveRole === 'owner' ? 'Owner (Full)' : 'Warden (Read-Only)'}
            tone={effectiveRole === 'owner' ? 'success' : 'info'}
          />
        </View>
        {!isLockedToWarden ? (
          <View style={styles.buttonRow}>
            <AppButton
              label="Owner View"
              size="sm"
              variant={effectiveRole === 'owner' ? 'primary' : 'outline'}
              onPress={() => {
                setRole('owner');
                setActionError(null);
              }}
              style={styles.flexButton}
            />
            <AppButton
              label="Warden View"
              size="sm"
              variant={effectiveRole === 'warden' ? 'primary' : 'outline'}
              onPress={() => {
                setRole('warden');
                setActionError(null);
              }}
              style={styles.flexButton}
            />
          </View>
        ) : null}
      </SurfaceCard>

      <SectionHeader
        title="Calculation Presets"
        subtitle="Inspect Indian PG calendar edge cases instantly"
      />
      <SurfaceCard>
        <View style={styles.presetGrid}>
          {PRESET_SCENARIOS.map((preset) => (
            <AppButton
              key={preset.id}
              label={preset.label}
              size="sm"
              variant={agreement.id === preset.agreement.id ? 'secondary' : 'outline'}
              onPress={() => loadPreset(preset)}
            />
          ))}
        </View>
      </SurfaceCard>

      {actionError ? (
        <ErrorState
          title="Validation / Rule Blocked"
          message={actionError}
          onRetry={() => setActionError(null)}
          retryLabel="Dismiss"
        />
      ) : null}

      {actionNotice ? (
        <SurfaceCard>
          <View style={styles.rowBetween}>
            <AppText variant="caption" color="primary" style={styles.flexText}>
              {actionNotice}
            </AppText>
            <StatusBadge label="Local Only" tone="info" />
          </View>
        </SurfaceCard>
      ) : null}

      <SectionHeader
        title="Current Agreement Summary"
        subtitle={`${agreement.agreementNumber} • ${agreement.billingCycle.toUpperCase()} cycle`}
      />
      <SurfaceCard padded={false}>
        <ListRow
          title="Agreement Status"
          subtitle="Draft → Active → Ended (immutable once closed)"
          leadingIcon="shield"
          trailingAccessory={
            <StatusBadge
              label={agreement.status.toUpperCase()}
              tone={statusTone(agreement.status)}
            />
          }
          showDivider
        />
        <ListRow
          title="Stay Start (Inclusive)"
          subtitle="First chargeable day of this agreement"
          leadingIcon="schedule"
          trailingText={formatIsoDateToIndian(agreement.startDate)}
          showDivider
        />
        <ListRow
          title="Agreement End (Exclusive)"
          subtitle="Checkout / stop date is not charged"
          leadingIcon="schedule"
          trailingText={
            agreement.endDate ? formatIsoDateToIndian(agreement.endDate) : 'Open-ended'
          }
          showDivider
        />
        <ListRow
          title="Due Day Policy"
          subtitle="First partial month due on start; others clamped"
          leadingIcon="info"
          trailingText={
            agreement.billingCycle === 'monthly' ? `Day ${agreement.dueDay}` : 'Period start'
          }
          showDivider
        />
        <ListRow
          title="Total Calculated Due"
          subtitle="Calculated rent due only — recorded payments excluded"
          leadingIcon="rupee"
          trailingAccessory={
            <View style={styles.amountCol}>
              <AppText variant="subheading" color="primary" tabularNums>
                {scheduleResult.schedule
                  ? formatPaiseInr(scheduleResult.schedule.totalAmountPaise)
                  : '—'}
              </AppText>
              <AppText variant="caption" color="textSecondary" tabularNums>
                {scheduleResult.schedule
                  ? `${scheduleResult.schedule.totalOccupiedDays} chargeable days`
                  : 'Check inputs'}
              </AppText>
            </View>
          }
        />
      </SurfaceCard>

      <SectionHeader
        title="Versioned Rent Terms"
        subtitle="Effective inclusively from date; zero overlaps allowed"
      />
      <SurfaceCard padded={false}>
        {agreement.terms.map((term, index) => (
          <ListRow
            key={term.id}
            title={formatPaiseInr(term.rentAmountPaise)}
            subtitle={`Effective from ${formatIsoDateToIndian(term.effectiveFrom)} (${agreement.billingCycle === 'monthly' ? 'per calendar month' : 'per day'})`}
            leadingIcon="rupee"
            trailingText={`v${index + 1}`}
            showDivider={index < agreement.terms.length - 1}
          />
        ))}
      </SurfaceCard>

      <SectionHeader
        title="Calculated Billing Periods"
        subtitle="Integer paise arithmetic with single ROUND_HALF_UP per period"
      />
      <SurfaceCard>
        <AppInput
          label="Preview Through Date (Exclusive YYYY-MM-DD)"
          value={throughDateInput}
          onChangeText={setThroughDateInput}
          placeholder="2026-04-01"
          helperText="Days before this date are included; this date itself is exclusive."
        />
      </SurfaceCard>

      {scheduleResult.error ? (
        <ErrorState title="Schedule Input Error" message={scheduleResult.error} />
      ) : scheduleResult.schedule && scheduleResult.schedule.periods.length === 0 ? (
        <EmptyState
          icon="schedule"
          title="Zero Chargeable Periods"
          description="Same-day check-in and check-out or a cancelled draft produces 0 chargeable days and ₹0."
        />
      ) : (
        <SurfaceCard padded={false}>
          {scheduleResult.schedule?.periods.map((period, idx) => {
            const sliceSummary =
              period.termSlices.length > 1
                ? ` • ${period.termSlices
                    .map((s) => `${s.days}d @ ${formatPaiseInr(s.rentAmountPaise)}`)
                    .join(' + ')}`
                : '';

            return (
              <ListRow
                key={`${period.periodStart}-${idx}`}
                title={`${formatIsoDateToIndian(period.periodStart)} → ${formatIsoDateToIndian(period.periodEndExclusive)}`}
                subtitle={`Due ${formatIsoDateToIndian(period.dueDate)} • ${period.occupiedDays}/${period.denominatorDays} days${sliceSummary}`}
                leadingIcon="payments"
                trailingText={formatPaiseInr(period.calculatedAmountPaise)}
                showDivider={idx < (scheduleResult.schedule?.periods.length ?? 0) - 1}
              />
            );
          })}
        </SurfaceCard>
      )}

      {permissions.canCreateDraft ? (
        <>
          <SectionHeader
            title="Owner Lifecycle & Term Controls"
            subtitle="Simulates rent agreement lifecycle and immutability rules"
          />

          {(permissions.canActivate ||
            permissions.canEnd ||
            permissions.canCancel ||
            permissions.canAddTerm) && (
            <SurfaceCard>
              {permissions.canAddTerm ? (
                <View style={styles.sectionBlock}>
                  <AppText variant="subheading" color="textPrimary">
                    Add Versioned Rent Term
                  </AppText>
                  <View
                    style={[
                      styles.splitRow,
                      layout.isSmallPhone && styles.splitRowStacked,
                    ]}>
                    <AppInput
                      label="Effective From"
                      value={newTermDate}
                      onChangeText={setNewTermDate}
                      placeholder="YYYY-MM-DD"
                      containerStyle={!layout.isSmallPhone ? styles.flexButton : undefined}
                    />
                    <AppInput
                      label="Rent (INR)"
                      value={newTermRupees}
                      onChangeText={setNewTermRupees}
                      placeholder="13500"
                      keyboardType="decimal-pad"
                      containerStyle={!layout.isSmallPhone ? styles.flexButton : undefined}
                    />
                  </View>
                  <AppButton
                    label="Append Rent Term"
                    variant="secondary"
                    leadingIcon="add"
                    onPress={handleAddTerm}
                  />
                </View>
              ) : null}

              {(permissions.canActivate || permissions.canEnd || permissions.canCancel) && (
                <View style={styles.sectionBlock}>
                  <AppInput
                    label="End / Checkout Date (Exclusive YYYY-MM-DD)"
                    value={actionEndDate}
                    onChangeText={setActionEndDate}
                    placeholder="2026-03-20"
                  />
                  <View style={styles.buttonRow}>
                    {permissions.canActivate ? (
                      <AppButton
                        label="Activate"
                        variant="primary"
                        leadingIcon="check"
                        onPress={() => setPendingAction('activate')}
                        style={styles.flexButton}
                      />
                    ) : null}
                    {permissions.canEnd ? (
                      <AppButton
                        label="End Agreement"
                        variant="outline"
                        onPress={() => setPendingAction('end')}
                        style={styles.flexButton}
                      />
                    ) : null}
                    {permissions.canCancel ? (
                      <AppButton
                        label="Cancel Draft"
                        variant="danger"
                        onPress={() => setPendingAction('cancel')}
                        style={styles.flexButton}
                      />
                    ) : null}
                  </View>
                  {agreement.status === 'active' || agreement.status === 'draft' ? (
                    <AppButton
                      label="Simulate Stay Checkout / Transfer"
                      variant="outline"
                      leadingIcon="tenants"
                      onPress={() => setPendingAction('stay_close')}
                    />
                  ) : null}
                </View>
              )}
            </SurfaceCard>
          )}

          <SectionHeader
            title="Create New Local Draft Agreement"
            subtitle="Test custom monthly or daily agreements locally"
          />
          <SurfaceCard>
            <View style={styles.buttonRow}>
              <AppButton
                label="Monthly"
                size="sm"
                variant={draftCycle === 'monthly' ? 'primary' : 'outline'}
                onPress={() => setDraftCycle('monthly')}
                style={styles.flexButton}
              />
              <AppButton
                label="Daily"
                size="sm"
                variant={draftCycle === 'daily' ? 'primary' : 'outline'}
                onPress={() => setDraftCycle('daily')}
                style={styles.flexButton}
              />
            </View>
            <View
              style={[
                styles.splitRow,
                layout.isSmallPhone && styles.splitRowStacked,
              ]}>
              <AppInput
                label="Start Date"
                value={draftStartDate}
                onChangeText={setDraftStartDate}
                placeholder="2026-05-01"
                containerStyle={!layout.isSmallPhone ? styles.flexButton : undefined}
              />
              <AppInput
                label="End Date (Optional)"
                value={draftEndDate}
                onChangeText={setDraftEndDate}
                placeholder="YYYY-MM-DD"
                containerStyle={!layout.isSmallPhone ? styles.flexButton : undefined}
              />
            </View>
            <View
              style={[
                styles.splitRow,
                layout.isSmallPhone && styles.splitRowStacked,
              ]}>
              <AppInput
                label="Due Day (1–31)"
                value={draftDueDay}
                onChangeText={setDraftDueDay}
                keyboardType="number-pad"
                containerStyle={!layout.isSmallPhone ? styles.flexButton : undefined}
              />
              <AppInput
                label="Initial Rent (INR)"
                value={draftRentRupees}
                onChangeText={setDraftRentRupees}
                keyboardType="decimal-pad"
                containerStyle={!layout.isSmallPhone ? styles.flexButton : undefined}
              />
            </View>
            <AppButton
              label="Create Draft Agreement"
              leadingIcon="add"
              onPress={handleCreateDraft}
            />
          </SurfaceCard>
        </>
      ) : (
        <SurfaceCard>
          <View style={styles.rowBetween}>
            <AppText variant="body" color="textSecondary" style={styles.flexText}>
              Signed in as Warden: creating agreements, adding rent terms, activating, ending, and cancelling are restricted to active property owners.
            </AppText>
            <StatusBadge label="Read-Only" tone="neutral" />
          </View>
        </SurfaceCard>
      )}

      <ConfirmDialog
        visible={pendingAction !== null}
        title={
          pendingAction === 'activate'
            ? 'Activate Rent Agreement?'
            : pendingAction === 'cancel'
              ? 'Cancel Draft Agreement?'
              : pendingAction === 'stay_close'
                ? 'Simulate Stay Checkout / Transfer?'
                : 'End Active Agreement?'
        }
        message={
          pendingAction === 'activate'
            ? 'Activating locks agreement cycle, start date, due day, and historical terms. Future rate changes require new versioned terms.'
            : pendingAction === 'cancel'
              ? 'Cancelled drafts become permanently immutable and produce zero billing periods.'
              : pendingAction === 'stay_close'
                ? `Closing stay at ${formatIsoDateToIndian(actionEndDate.trim())} ends any active agreement without cloning it onto a transfer stay.`
                : `Ending this agreement sets its exclusive end date to ${formatIsoDateToIndian(actionEndDate.trim())} and makes it immutable.`
        }
        confirmLabel={
          pendingAction === 'activate'
            ? 'Activate'
            : pendingAction === 'cancel'
              ? 'Cancel Draft'
              : pendingAction === 'stay_close'
                ? 'Simulate Close'
                : 'End Agreement'
        }
        destructive={pendingAction === 'cancel' || pendingAction === 'end'}
        icon={pendingAction === 'cancel' ? 'warning' : 'shield'}
        onConfirm={handleConfirmLifecycleAction}
        onCancel={() => setPendingAction(null)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    gap: Spacing.lg,
  },
  rowBetween: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  flexText: {
    flex: 1,
    minWidth: 160,
    gap: Spacing.xxs,
  },
  buttonRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.sm,
  },
  splitRow: {
    flexDirection: 'row',
    gap: Spacing.sm,
  },
  splitRowStacked: {
    flexDirection: 'column',
  },
  flexButton: {
    flex: 1,
    minWidth: 120,
  },
  presetGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.sm,
  },
  sectionBlock: {
    gap: Spacing.sm,
  },
  amountCol: {
    alignItems: 'flex-end',
    gap: Spacing.xxs,
  },
});
