import { computeDepositBalanceSummary } from '@/features/deposits/balance';
import {
  computePeriodAllocationSummary,
  computePaymentAllocationSummary,
} from '@/features/financial';
import { addPaiseSafe } from '@/features/financial/paise';
import {
  compareIsoDates,
  getMonthStartIso,
  getNextMonthStartIso,
  parseIsoDate,
} from '@/features/rent/dates';
import {
  buildActiveStayByBedMap,
  computePropertyStructureSummary,
  resolveBedViewModelsForRoom,
} from '@/features/structure/occupancy';
import { formatPaiseInr } from '@/utils/format';

import type {
  HomeAgreementDbRow,
  HomeBillingPeriodDbRow,
  HomeDashboardComputedResult,
  HomeDashboardMetrics,
  HomeDepositTransactionDbRow,
  HomeOperationalAlert,
  HomePaymentAllocationDbRow,
  HomePaymentDbRow,
  HomeRawPropertyDataset,
  HomeSecurityDepositDbRow,
} from './types';

const MONTH_SHORT_NAMES = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

export const INITIAL_HOME_METRICS: HomeDashboardMetrics = {
  activeBuildingsCount: 0,
  activeRoomsCount: 0,
  totalActiveBedsCount: 0,
  occupiableBedsCount: 0,
  occupiedBedsCount: 0,
  vacantBedsCount: 0,
  unavailableBedsCount: 0,
  occupancyPercent: 0,
  activeResidentsCount: 0,
  activeStaysCount: 0,
  monthAllocatedCollectedPaise: 0,
  monthPostedReceiptsPaise: 0,
  monthPostedPaymentCount: 0,
  pendingRentPaise: 0,
  pendingPeriodsCount: 0,
  overdueRentPaise: 0,
  overduePeriodsCount: 0,
  overdueTenantsCount: 0,
  upcomingPendingRentPaise: 0,
  unallocatedAdvancesPaise: 0,
  paymentsWithAdvanceCount: 0,
  openDepositsCount: 0,
  settledDepositsCount: 0,
  openDepositsHeldBalancePaise: 0,
  openDepositsRemainingToCollectPaise: 0,
  activeStaysWithoutAgreementCount: 0,
  transferredStaysWithoutAgreementCount: 0,
  draftAgreementsCount: 0,
  agreementsNeedingPeriodsCount: 0,
};

export function formatMonthYearLabelFromIso(isoDate: string): string {
  const { year, month } = parseIsoDate(isoDate, 'dashboard date');
  const monthLabel = MONTH_SHORT_NAMES[month - 1] ?? 'Jan';
  return `${monthLabel} ${year}`;
}

export function computeHomeOccupancyAndResidents(
  dataset: Pick<
    HomeRawPropertyDataset,
    | 'propertyId'
    | 'buildings'
    | 'floors'
    | 'rooms'
    | 'beds'
    | 'activeStays'
    | 'rawActiveStays'
    | 'tenants'
  >
): {
  activeBuildingsCount: number;
  activeRoomsCount: number;
  totalActiveBedsCount: number;
  occupiableBedsCount: number;
  occupiedBedsCount: number;
  vacantBedsCount: number;
  unavailableBedsCount: number;
  occupancyPercent: number;
  activeResidentsCount: number;
  activeStaysCount: number;
} {
  const buildings = dataset.buildings.filter(
    (b) => b.propertyId === dataset.propertyId
  );
  const floors = dataset.floors.filter(
    (f) => f.propertyId === dataset.propertyId
  );
  const rooms = dataset.rooms.filter(
    (r) => r.propertyId === dataset.propertyId
  );
  const beds = dataset.beds.filter((b) => b.propertyId === dataset.propertyId);
  const activeStays = dataset.activeStays.filter(
    (s) => s.propertyId === dataset.propertyId && s.status === 'active'
  );
  const rawActiveStays = dataset.rawActiveStays.filter(
    (s) => s.property_id === dataset.propertyId && s.status === 'active'
  );

  const summary = computePropertyStructureSummary({
    buildings,
    floors,
    rooms,
    beds,
    activeStays,
    occupancyStatus: 'ready',
  });

  const buildingsById = new Map(buildings.map((b) => [b.id, b]));
  const floorsById = new Map(floors.map((f) => [f.id, f]));
  const activeStayByBed = buildActiveStayByBedMap(activeStays, 'ready');

  let unavailableBedsCount = 0;
  for (const room of rooms) {
    const floor = floorsById.get(room.floorId);
    const building = floor ? buildingsById.get(floor.buildingId) : undefined;
    const models = resolveBedViewModelsForRoom({
      room,
      floor,
      building,
      beds,
      activeStayByBed,
      occupancyStatus: 'ready',
    });
    for (const model of models) {
      if (model.availabilityState === 'unavailable') {
        unavailableBedsCount += 1;
      }
    }
  }

  const occupiedBedsCount = summary.occupiedBeds ?? 0;
  const vacantBedsCount = summary.availableBeds ?? 0;
  const occupiableBedsCount = occupiedBedsCount + vacantBedsCount;
  const occupancyPercent =
    occupiableBedsCount > 0
      ? Math.min(
          100,
          Math.max(0, Math.round((occupiedBedsCount * 100) / occupiableBedsCount))
        )
      : 0;

  const tenantStatusById = new Map(
    dataset.tenants
      .filter((t) => t.property_id === dataset.propertyId)
      .map((t) => [t.id, t.status])
  );

  const activeResidentIds = new Set<string>();
  for (const stay of rawActiveStays) {
    const tenantStatus = tenantStatusById.get(stay.tenant_id);
    if (tenantStatus === 'archived') {
      continue;
    }
    activeResidentIds.add(stay.tenant_id);
  }

  return {
    activeBuildingsCount: summary.activeBuildings,
    activeRoomsCount: summary.activeRooms,
    totalActiveBedsCount: summary.activeBeds,
    occupiableBedsCount,
    occupiedBedsCount,
    vacantBedsCount,
    unavailableBedsCount,
    occupancyPercent,
    activeResidentsCount: activeResidentIds.size,
    activeStaysCount: rawActiveStays.length,
  };
}

export function computeHomeRentAndPaymentMetrics(params: {
  propertyId: string;
  todayIst: string;
  billingPeriods: readonly HomeBillingPeriodDbRow[];
  payments: readonly HomePaymentDbRow[];
  paymentAllocations: readonly HomePaymentAllocationDbRow[];
}): {
  currentMonthStartIso: string;
  nextMonthStartIso: string;
  currentMonthLabel: string;
  monthAllocatedCollectedPaise: number;
  monthPostedReceiptsPaise: number;
  monthPostedPaymentCount: number;
  pendingRentPaise: number;
  pendingPeriodsCount: number;
  overdueRentPaise: number;
  overduePeriodsCount: number;
  overdueTenantsCount: number;
  upcomingPendingRentPaise: number;
  unallocatedAdvancesPaise: number;
  paymentsWithAdvanceCount: number;
} {
  const { propertyId, todayIst } = params;
  const currentMonthStartIso = getMonthStartIso(todayIst);
  const nextMonthStartIso = getNextMonthStartIso(todayIst);
  const currentMonthLabel = formatMonthYearLabelFromIso(todayIst);

  const propertyPeriods = params.billingPeriods.filter(
    (p) => p.property_id === propertyId
  );
  const propertyPayments = params.payments.filter(
    (p) => p.property_id === propertyId
  );
  const propertyAllocations = params.paymentAllocations.filter(
    (a) => a.property_id === propertyId
  );

  const allocationsForMath = propertyAllocations.map((a) => ({
    id: a.id,
    paymentId: a.payment_id,
    billingPeriodId: a.billing_period_id,
    stayId: a.stay_id,
    propertyId: a.property_id,
    amountPaise: a.amount_paise,
    status: a.status,
  }));

  const monthPaymentIds = new Set<string>();
  const monthPostedReceiptAmounts: number[] = [];
  let monthPostedPaymentCount = 0;

  const advanceAmounts: number[] = [];
  let paymentsWithAdvanceCount = 0;

  const allocationsByPayment = new Map<string, typeof allocationsForMath>();
  for (const alloc of allocationsForMath) {
    const bucket = allocationsByPayment.get(alloc.paymentId) ?? [];
    bucket.push(alloc);
    allocationsByPayment.set(alloc.paymentId, bucket);
  }

  for (const payment of propertyPayments) {
    if (payment.status !== 'posted') {
      continue;
    }

    const paymentAllocs = allocationsByPayment.get(payment.id) ?? [];
    const summary = computePaymentAllocationSummary(
      {
        id: payment.id,
        propertyId: payment.property_id,
        stayId: payment.stay_id,
        amountPaise: payment.amount_paise,
        status: payment.status,
      },
      paymentAllocs
    );

    if (summary.unallocatedPaise > 0) {
      advanceAmounts.push(summary.unallocatedPaise);
      paymentsWithAdvanceCount += 1;
    }

    if (
      compareIsoDates(payment.payment_date, currentMonthStartIso) >= 0 &&
      compareIsoDates(payment.payment_date, nextMonthStartIso) < 0
    ) {
      monthPaymentIds.add(payment.id);
      monthPostedReceiptAmounts.push(payment.amount_paise);
      monthPostedPaymentCount += 1;
    }
  }

  const monthAllocatedAmounts: number[] = [];
  for (const alloc of allocationsForMath) {
    if (alloc.status === 'active' && monthPaymentIds.has(alloc.paymentId)) {
      monthAllocatedAmounts.push(alloc.amountPaise);
    }
  }

  const allocationsByPeriod = new Map<string, typeof allocationsForMath>();
  for (const alloc of allocationsForMath) {
    if (alloc.status !== 'active') {
      continue;
    }
    const bucket = allocationsByPeriod.get(alloc.billingPeriodId) ?? [];
    bucket.push(alloc);
    allocationsByPeriod.set(alloc.billingPeriodId, bucket);
  }

  const pendingAmounts: number[] = [];
  const overdueAmounts: number[] = [];
  const upcomingAmounts: number[] = [];
  let pendingPeriodsCount = 0;
  let overduePeriodsCount = 0;
  const overdueTenantIds = new Set<string>();

  for (const period of propertyPeriods) {
    if (period.status !== 'calculated') {
      continue;
    }

    const periodSummary = computePeriodAllocationSummary(
      {
        id: period.id,
        calculatedAmountPaise: period.calculated_amount_paise,
      },
      allocationsByPeriod.get(period.id) ?? []
    );

    const remainingDuePaise = periodSummary.remainingDuePaise ?? 0;
    if (remainingDuePaise <= 0) {
      continue;
    }

    pendingPeriodsCount += 1;
    pendingAmounts.push(remainingDuePaise);

    if (compareIsoDates(period.due_date, todayIst) < 0) {
      overduePeriodsCount += 1;
      overdueAmounts.push(remainingDuePaise);
      overdueTenantIds.add(period.tenant_id);
    } else {
      upcomingAmounts.push(remainingDuePaise);
    }
  }

  return {
    currentMonthStartIso,
    nextMonthStartIso,
    currentMonthLabel,
    monthAllocatedCollectedPaise: addPaiseSafe(monthAllocatedAmounts),
    monthPostedReceiptsPaise: addPaiseSafe(monthPostedReceiptAmounts),
    monthPostedPaymentCount,
    pendingRentPaise: addPaiseSafe(pendingAmounts),
    pendingPeriodsCount,
    overdueRentPaise: addPaiseSafe(overdueAmounts),
    overduePeriodsCount,
    overdueTenantsCount: overdueTenantIds.size,
    upcomingPendingRentPaise: addPaiseSafe(upcomingAmounts),
    unallocatedAdvancesPaise: addPaiseSafe(advanceAmounts),
    paymentsWithAdvanceCount,
  };
}

export function computeHomeDepositMetrics(params: {
  propertyId: string;
  deposits: readonly HomeSecurityDepositDbRow[];
  depositTransactions: readonly HomeDepositTransactionDbRow[];
}): {
  openDepositsCount: number;
  settledDepositsCount: number;
  openDepositsHeldBalancePaise: number;
  openDepositsRemainingToCollectPaise: number;
} {
  const { propertyId } = params;
  const propertyDeposits = params.deposits.filter(
    (d) => d.property_id === propertyId
  );
  const txnsByDeposit = new Map<string, HomeDepositTransactionDbRow[]>();
  for (const txn of params.depositTransactions) {
    if (txn.property_id !== propertyId) {
      continue;
    }
    const bucket = txnsByDeposit.get(txn.deposit_id) ?? [];
    bucket.push(txn);
    txnsByDeposit.set(txn.deposit_id, bucket);
  }

  let openDepositsCount = 0;
  let settledDepositsCount = 0;
  const openHeldAmounts: number[] = [];
  const openRemainingExpectedAmounts: number[] = [];

  for (const deposit of propertyDeposits) {
    if (deposit.status === 'settled') {
      settledDepositsCount += 1;
      continue;
    }

    openDepositsCount += 1;
    const depositTxns = (txnsByDeposit.get(deposit.id) ?? []).map((t) => ({
      depositId: t.deposit_id,
      transactionType: t.transaction_type,
      amountPaise: t.amount_paise,
      status: t.status,
    }));

    const balance = computeDepositBalanceSummary({
      deposit: {
        id: deposit.id,
        status: deposit.status,
        expectedAmountPaise: deposit.expected_amount_paise,
      },
      transactions: depositTxns,
    });

    openHeldAmounts.push(balance.heldBalancePaise);
    if (
      balance.remainingToCollectPaise !== null &&
      balance.remainingToCollectPaise > 0
    ) {
      openRemainingExpectedAmounts.push(balance.remainingToCollectPaise);
    }
  }

  return {
    openDepositsCount,
    settledDepositsCount,
    openDepositsHeldBalancePaise: addPaiseSafe(openHeldAmounts),
    openDepositsRemainingToCollectPaise: addPaiseSafe(
      openRemainingExpectedAmounts
    ),
  };
}

export function computeHomeAgreementWorkflowCounts(params: {
  propertyId: string;
  activeStays: readonly { id: string; property_id: string; tenant_id: string; previous_stay_id: string | null; status: string }[];
  agreements: readonly HomeAgreementDbRow[];
  billingPeriods: readonly HomeBillingPeriodDbRow[];
}): {
  activeStaysWithoutAgreement: {
    stayId: string;
    tenantId: string;
    isTransferred: boolean;
  }[];
  draftAgreementsCount: number;
  agreementsNeedingPeriods: HomeAgreementDbRow[];
} {
  const { propertyId } = params;
  const propertyAgreements = params.agreements.filter(
    (a) => a.property_id === propertyId
  );

  const calculatedPeriodCountByAgreement = new Map<string, number>();
  for (const period of params.billingPeriods) {
    if (period.property_id !== propertyId || period.status !== 'calculated') {
      continue;
    }
    calculatedPeriodCountByAgreement.set(
      period.agreement_id,
      (calculatedPeriodCountByAgreement.get(period.agreement_id) ?? 0) + 1
    );
  }

  const stayIdsWithLiveOrDraft = new Set<string>();
  let draftAgreementsCount = 0;
  const agreementsNeedingPeriods: HomeAgreementDbRow[] = [];

  for (const agr of propertyAgreements) {
    if (agr.status === 'active' || agr.status === 'draft') {
      stayIdsWithLiveOrDraft.add(agr.stay_id);
    }
    if (agr.status === 'draft') {
      draftAgreementsCount += 1;
    }
    if (
      (agr.status === 'active' || agr.status === 'ended') &&
      (calculatedPeriodCountByAgreement.get(agr.id) ?? 0) === 0 &&
      agr.end_date !== agr.start_date
    ) {
      agreementsNeedingPeriods.push(agr);
    }
  }

  const activeStaysWithoutAgreement = params.activeStays
    .filter((s) => s.property_id === propertyId && s.status === 'active')
    .filter((s) => !stayIdsWithLiveOrDraft.has(s.id))
    .map((s) => ({
      stayId: s.id,
      tenantId: s.tenant_id,
      isTransferred: s.previous_stay_id !== null,
    }));

  return {
    activeStaysWithoutAgreement,
    draftAgreementsCount,
    agreementsNeedingPeriods,
  };
}

export function buildHomeOperationalAlerts(params: {
  metrics: HomeDashboardMetrics;
  activeStaysWithoutAgreement: readonly {
    stayId: string;
    tenantId: string;
    isTransferred: boolean;
  }[];
  agreementsNeedingPeriods: readonly HomeAgreementDbRow[];
  canManageFinancials: boolean;
}): HomeOperationalAlert[] {
  const {
    metrics,
    activeStaysWithoutAgreement,
    agreementsNeedingPeriods,
    canManageFinancials,
  } = params;
  const alerts: HomeOperationalAlert[] = [];

  if (metrics.overduePeriodsCount > 0) {
    alerts.push({
      id: 'overdue_rent',
      kind: 'overdue_rent',
      severity: 'error',
      title: `${metrics.overduePeriodsCount} Overdue Billing Period${metrics.overduePeriodsCount === 1 ? '' : 's'}`,
      description: `${formatPaiseInr(metrics.overdueRentPaise)} overdue across ${metrics.overdueTenantsCount} resident${metrics.overdueTenantsCount === 1 ? '' : 's'}.`,
      badgeLabel: 'Overdue',
      target: { kind: 'payments' },
    });
  }

  const transferredMissing = activeStaysWithoutAgreement.filter(
    (s) => s.isTransferred
  );
  if (transferredMissing.length > 0) {
    const single = transferredMissing.length === 1 ? transferredMissing[0] : null;
    alerts.push({
      id: 'transferred_stay_no_agreement',
      kind: 'transferred_stay_no_agreement',
      severity: 'warning',
      title: `${transferredMissing.length} Transferred Stay${transferredMissing.length === 1 ? '' : 's'} Need Agreement Setup`,
      description: canManageFinancials
        ? 'Bed transfers preserve old agreements separately. Create a new rent agreement for the transferred stay.'
        : 'Bed transfers preserve old agreements separately. Property owner action required for a new agreement.',
      badgeLabel: 'Transfer',
      target: single
        ? { kind: 'tenant_detail', tenantId: single.tenantId }
        : { kind: 'payments' },
    });
  }

  const nonTransferredMissing = activeStaysWithoutAgreement.filter(
    (s) => !s.isTransferred
  );
  if (nonTransferredMissing.length > 0) {
    const single =
      nonTransferredMissing.length === 1 ? nonTransferredMissing[0] : null;
    alerts.push({
      id: 'active_stay_no_agreement',
      kind: 'active_stay_no_agreement',
      severity: 'warning',
      title: `${nonTransferredMissing.length} Active Stay${nonTransferredMissing.length === 1 ? '' : 's'} Without Agreement`,
      description: canManageFinancials
        ? 'Open resident profile to set up rent terms and activate a rent agreement.'
        : 'Active resident stay has no rent agreement yet (owner permission required).',
      badgeLabel: 'No Agreement',
      target: single
        ? { kind: 'tenant_detail', tenantId: single.tenantId }
        : { kind: 'tenants' },
    });
  }

  if (agreementsNeedingPeriods.length > 0) {
    const singleAgr =
      agreementsNeedingPeriods.length === 1
        ? agreementsNeedingPeriods[0]
        : null;
    alerts.push({
      id: 'agreements_missing_periods',
      kind: 'agreements_missing_periods',
      severity: 'warning',
      title: `${agreementsNeedingPeriods.length} Agreement${agreementsNeedingPeriods.length === 1 ? '' : 's'} Missing Billing Periods`,
      description: canManageFinancials
        ? 'Review schedule and generate persisted billing periods so rent dues can be tracked.'
        : 'Activated agreement has zero generated billing periods (owner permission required).',
      badgeLabel: 'No Periods',
      target: singleAgr
        ? { kind: 'tenant_detail', tenantId: singleAgr.tenant_id }
        : { kind: 'payments' },
    });
  }

  if (metrics.draftAgreementsCount > 0) {
    alerts.push({
      id: 'draft_agreements_pending',
      kind: 'draft_agreements_pending',
      severity: 'info',
      title: `${metrics.draftAgreementsCount} Draft Agreement${metrics.draftAgreementsCount === 1 ? '' : 's'} Pending`,
      description: canManageFinancials
        ? 'Review and activate draft agreements when ready to begin billing.'
        : 'Draft agreements are awaiting owner activation.',
      badgeLabel: 'Draft',
      target: { kind: 'payments' },
    });
  }

  if (metrics.openDepositsRemainingToCollectPaise > 0) {
    alerts.push({
      id: 'deposit_expected_pending',
      kind: 'deposit_expected_pending',
      severity: 'info',
      title: 'Security Deposit Collection Pending',
      description: `${formatPaiseInr(metrics.openDepositsRemainingToCollectPaise)} expected across ${metrics.openDepositsCount} open deposit${metrics.openDepositsCount === 1 ? '' : 's'}.`,
      badgeLabel: 'Deposit',
      target: { kind: 'deposits' },
    });
  }

  if (metrics.vacantBedsCount > 0 && metrics.occupiableBedsCount > 0) {
    alerts.push({
      id: 'vacant_beds_available',
      kind: 'vacant_beds_available',
      severity: 'info',
      title: `${metrics.vacantBedsCount} Vacant Bed${metrics.vacantBedsCount === 1 ? '' : 's'} Available`,
      description: `${metrics.occupiedBedsCount} of ${metrics.occupiableBedsCount} occupiable beds occupied (${metrics.occupancyPercent}%).`,
      badgeLabel: 'Vacant',
      target: { kind: 'rooms' },
    });
  }

  return alerts;
}

export function computeHomeDashboardData(params: {
  dataset: HomeRawPropertyDataset;
  todayIst: string;
  canManageFinancials: boolean;
}): HomeDashboardComputedResult {
  const { dataset, todayIst, canManageFinancials } = params;
  const { propertyId } = dataset;

  const occupancy = computeHomeOccupancyAndResidents(dataset);
  const rentAndPayments = computeHomeRentAndPaymentMetrics({
    propertyId,
    todayIst,
    billingPeriods: dataset.billingPeriods,
    payments: dataset.payments,
    paymentAllocations: dataset.paymentAllocations,
  });
  const deposits = computeHomeDepositMetrics({
    propertyId,
    deposits: dataset.deposits,
    depositTransactions: dataset.depositTransactions,
  });
  const workflowCounts = computeHomeAgreementWorkflowCounts({
    propertyId,
    activeStays: dataset.rawActiveStays,
    agreements: dataset.agreements,
    billingPeriods: dataset.billingPeriods,
  });

  const transferredStaysWithoutAgreementCount =
    workflowCounts.activeStaysWithoutAgreement.filter(
      (item) => item.isTransferred
    ).length;

  const metrics: HomeDashboardMetrics = {
    activeBuildingsCount: occupancy.activeBuildingsCount,
    activeRoomsCount: occupancy.activeRoomsCount,
    totalActiveBedsCount: occupancy.totalActiveBedsCount,
    occupiableBedsCount: occupancy.occupiableBedsCount,
    occupiedBedsCount: occupancy.occupiedBedsCount,
    vacantBedsCount: occupancy.vacantBedsCount,
    unavailableBedsCount: occupancy.unavailableBedsCount,
    occupancyPercent: occupancy.occupancyPercent,
    activeResidentsCount: occupancy.activeResidentsCount,
    activeStaysCount: occupancy.activeStaysCount,
    monthAllocatedCollectedPaise: rentAndPayments.monthAllocatedCollectedPaise,
    monthPostedReceiptsPaise: rentAndPayments.monthPostedReceiptsPaise,
    monthPostedPaymentCount: rentAndPayments.monthPostedPaymentCount,
    pendingRentPaise: rentAndPayments.pendingRentPaise,
    pendingPeriodsCount: rentAndPayments.pendingPeriodsCount,
    overdueRentPaise: rentAndPayments.overdueRentPaise,
    overduePeriodsCount: rentAndPayments.overduePeriodsCount,
    overdueTenantsCount: rentAndPayments.overdueTenantsCount,
    upcomingPendingRentPaise: rentAndPayments.upcomingPendingRentPaise,
    unallocatedAdvancesPaise: rentAndPayments.unallocatedAdvancesPaise,
    paymentsWithAdvanceCount: rentAndPayments.paymentsWithAdvanceCount,
    openDepositsCount: deposits.openDepositsCount,
    settledDepositsCount: deposits.settledDepositsCount,
    openDepositsHeldBalancePaise: deposits.openDepositsHeldBalancePaise,
    openDepositsRemainingToCollectPaise:
      deposits.openDepositsRemainingToCollectPaise,
    activeStaysWithoutAgreementCount:
      workflowCounts.activeStaysWithoutAgreement.length,
    transferredStaysWithoutAgreementCount,
    draftAgreementsCount: workflowCounts.draftAgreementsCount,
    agreementsNeedingPeriodsCount:
      workflowCounts.agreementsNeedingPeriods.length,
  };

  const alerts = buildHomeOperationalAlerts({
    metrics,
    activeStaysWithoutAgreement: workflowCounts.activeStaysWithoutAgreement,
    agreementsNeedingPeriods: workflowCounts.agreementsNeedingPeriods,
    canManageFinancials,
  });

  return {
    todayIst,
    currentMonthLabel: rentAndPayments.currentMonthLabel,
    currentMonthStartIso: rentAndPayments.currentMonthStartIso,
    nextMonthStartIso: rentAndPayments.nextMonthStartIso,
    metrics,
    alerts,
    isTruncated: dataset.isTruncated,
  };
}
