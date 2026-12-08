import type { PropertyRole } from '@/features/access/types';
import { formatIsoDateToIndian } from '@/utils/format';

import type {
  ActiveTenantRegisterReportResult,
  MonthlyCollectionReportResult,
  OccupancyReportResult,
  PendingRentReportResult,
  ReportCsvBuildOutcome,
  SecurityDepositRegisterReportResult,
} from './types';

function assertSafeNonNegativePaise(value: number, label: string): void {
  if (
    typeof value !== 'number' ||
    !Number.isSafeInteger(value) ||
    value < 0
  ) {
    throw new RangeError(`${label} must be a non-negative safe integer in paise.`);
  }
}

export function formatCsvInrDecimal(amountPaise: number): string {
  assertSafeNonNegativePaise(amountPaise, 'CSV INR amount');
  const big = BigInt(amountPaise);
  const whole = big / 100n;
  const remainder = big % 100n;
  return `${whole.toString()}.${remainder.toString().padStart(2, '0')}`;
}

export function sanitizeCsvCellForFormulaInjection(raw: string): string {
  if (raw.length === 0) {
    return '';
  }
  const firstChar = raw[0];
  const trimmedStart = raw.trimStart();
  const firstNonWs = trimmedStart[0];
  if (
    firstChar === '=' ||
    firstChar === '+' ||
    firstChar === '-' ||
    firstChar === '@' ||
    firstChar === '\t' ||
    firstChar === '\r' ||
    firstNonWs === '=' ||
    firstNonWs === '+' ||
    firstNonWs === '-' ||
    firstNonWs === '@'
  ) {
    return `'${raw}`;
  }
  return raw;
}

export function escapeCsvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) {
    return '';
  }
  const raw = typeof value === 'number' ? String(value) : value;
  const sanitized = sanitizeCsvCellForFormulaInjection(raw);
  const needsQuotes =
    sanitized.includes(',') ||
    sanitized.includes('"') ||
    sanitized.includes('\n') ||
    sanitized.includes('\r');
  if (!needsQuotes) {
    return sanitized;
  }
  return `"${sanitized.replaceAll('"', '""')}"`;
}

export function serializeCsvRows(
  rows: readonly (readonly (string | number | null | undefined)[])[]
): string {
  return rows
    .map((row) => row.map((cell) => escapeCsvCell(cell)).join(','))
    .join('\r\n');
}

function sanitizeFileNameSegment(value: string): string {
  const cleaned = value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return cleaned || 'property';
}

export interface ReportCsvAuthAndIntegrityContext {
  hasPropertyAccess: boolean;
  role: PropertyRole | null;
  propertyName: string;
  generatedDateIst: string;
  isTruncated: boolean;
  truncatedEntities?: readonly string[];
}

function checkExportPermissionAndCompleteness(
  ctx: ReportCsvAuthAndIntegrityContext
): { ok: true } | { ok: false; reason: 'unauthorized' | 'truncated'; message: string } {
  if (
    !ctx.hasPropertyAccess ||
    (ctx.role !== 'owner' && ctx.role !== 'warden')
  ) {
    return {
      ok: false,
      reason: 'unauthorized',
      message: 'Active property access is required before exporting reports.',
    };
  }

  if (ctx.isTruncated) {
    const entityList =
      ctx.truncatedEntities && ctx.truncatedEntities.length > 0
        ? ` (${ctx.truncatedEntities.join(', ')})`
        : '';
    return {
      ok: false,
      reason: 'truncated',
      message: `Export blocked because dataset records reached the safety cap${entityList}. Partial data cannot be exported as a complete report.`,
    };
  }

  return { ok: true };
}

function buildMetadataHeaderLines(params: {
  title: string;
  propertyName: string;
  reportingPeriod: string;
  generatedDateIst: string;
}): (string | number)[][] {
  return [
    ['Report Title', params.title],
    ['Property', params.propertyName],
    ['Reporting Period', params.reportingPeriod],
    ['Generated Date (IST)', formatIsoDateToIndian(params.generatedDateIst)],
    [],
  ];
}

export function buildMonthlyCollectionCsv(params: {
  ctx: ReportCsvAuthAndIntegrityContext;
  report: MonthlyCollectionReportResult;
  filterSummary?: string;
}): ReportCsvBuildOutcome {
  const gate = checkExportPermissionAndCompleteness(params.ctx);
  if (!gate.ok) {
    return gate;
  }

  const { report, ctx } = params;
  const reportingPeriod = `${report.monthOption.label} (${formatIsoDateToIndian(report.effectiveStartIso)} to ${formatIsoDateToIndian(report.effectiveEndInclusiveIso)})${params.filterSummary ? ` · ${params.filterSummary}` : ''}`;

  const tableRows: (string | number)[][] = [
    ...buildMetadataHeaderLines({
      title: 'Monthly Rent Collection Register',
      propertyName: ctx.propertyName,
      reportingPeriod,
      generatedDateIst: ctx.generatedDateIst,
    }),
    [
      'Tenant Name',
      'Stay Location',
      'Payment Date',
      'Payment Method & Reference',
      'Billing Period',
      'Allocated Rent (INR)',
      'Allocation Type',
      'Allocation Status',
    ],
    ...report.rows.map((row) => [
      row.tenantName,
      row.stayLabel,
      row.paymentDateLabel,
      row.paymentDisplayIdentifier,
      row.billingPeriodLabel,
      formatCsvInrDecimal(row.allocatedAmountPaise),
      row.isPartialPaymentAllocation ? 'Partial / Split Allocation' : 'Full Payment Allocation',
      row.allocationStatus === 'active' ? 'Active' : row.allocationStatus,
    ]),
    [],
    [
      'TOTAL ALLOCATED RENT (INR)',
      '',
      '',
      '',
      `${report.allocationCount} allocation(s) · ${report.paymentCount} payment(s)`,
      formatCsvInrDecimal(report.totalAllocatedRentPaise),
      '',
      '',
    ],
    [
      'Posted Receipts in Period (INR)',
      '',
      '',
      '',
      '',
      formatCsvInrDecimal(report.totalPostedReceiptsInScopePaise),
      '',
      '',
    ],
    [
      'Unallocated Advance Balance in Period (INR)',
      '',
      '',
      '',
      '',
      formatCsvInrDecimal(report.unallocatedAdvancesInScopePaise),
      '',
      '',
    ],
  ];

  return {
    ok: true,
    fileName: `binro_${sanitizeFileNameSegment(ctx.propertyName)}_monthly_collection_${report.monthOption.monthKey}.csv`,
    title: `Monthly Rent Collection — ${report.monthOption.label}`,
    csvContent: serializeCsvRows(tableRows),
    rowCount: report.rows.length,
  };
}

export function buildPendingRentCsv(params: {
  ctx: ReportCsvAuthAndIntegrityContext;
  report: PendingRentReportResult;
  filterSummary?: string;
}): ReportCsvBuildOutcome {
  const gate = checkExportPermissionAndCompleteness(params.ctx);
  if (!gate.ok) {
    return gate;
  }

  const { report, ctx } = params;
  const reportingPeriod = `As of ${formatIsoDateToIndian(report.todayIst)} (IST)${params.filterSummary ? ` · ${params.filterSummary}` : ''}`;

  const tableRows: (string | number)[][] = [
    ...buildMetadataHeaderLines({
      title: 'Pending Rent & Overdue Dues',
      propertyName: ctx.propertyName,
      reportingPeriod,
      generatedDateIst: ctx.generatedDateIst,
    }),
    [
      'Tenant Name',
      'Stay Location',
      'Billing Period',
      'Due Date',
      'Due Status',
      'Expected Rent (INR)',
      'Allocated Paid (INR)',
      'Remaining Balance (INR)',
    ],
    ...report.rows.map((row) => [
      row.tenantName,
      row.stayLabel,
      row.billingPeriodLabel,
      row.dueDateLabel,
      row.isOverdue
        ? `Overdue (${row.overdueDays} day${row.overdueDays === 1 ? '' : 's'})`
        : 'Pending (Not Past Due)',
      formatCsvInrDecimal(row.expectedAmountPaise),
      formatCsvInrDecimal(row.allocatedPaise),
      formatCsvInrDecimal(row.remainingBalancePaise),
    ]),
    [],
    [
      'TOTAL PENDING RENT (INR)',
      '',
      `${report.pendingPeriodsCount} period(s) · ${report.tenantCount} tenant(s)`,
      '',
      '',
      '',
      '',
      formatCsvInrDecimal(report.totalPendingPaise),
    ],
    [
      'TOTAL OVERDUE RENT (INR)',
      '',
      `${report.overduePeriodsCount} overdue period(s)`,
      '',
      '',
      '',
      '',
      formatCsvInrDecimal(report.totalOverduePaise),
    ],
  ];

  return {
    ok: true,
    fileName: `binro_${sanitizeFileNameSegment(ctx.propertyName)}_pending_rent_${report.todayIst}.csv`,
    title: 'Pending Rent & Overdue Dues',
    csvContent: serializeCsvRows(tableRows),
    rowCount: report.rows.length,
  };
}

export function buildOccupancyCsv(params: {
  ctx: ReportCsvAuthAndIntegrityContext;
  report: OccupancyReportResult;
  filterSummary?: string;
}): ReportCsvBuildOutcome {
  const gate = checkExportPermissionAndCompleteness(params.ctx);
  if (!gate.ok) {
    return gate;
  }

  const { report, ctx } = params;
  const reportingPeriod = `Current Property Snapshot (${formatIsoDateToIndian(ctx.generatedDateIst)})${params.filterSummary ? ` · ${params.filterSummary}` : ''}`;

  const tableRows: (string | number)[][] = [
    ...buildMetadataHeaderLines({
      title: 'Occupancy & Vacant-Bed Report',
      propertyName: ctx.propertyName,
      reportingPeriod,
      generatedDateIst: ctx.generatedDateIst,
    }),
    [
      'Building',
      'Floor',
      'Room',
      'Valid Beds',
      'Occupied Beds',
      'Vacant Beds',
      'Unavailable / Inactive Beds',
      'Occupancy (%)',
    ],
    ...report.roomRows.map((row) => [
      row.buildingName,
      row.floorLabel,
      `Room ${row.roomLabel}`,
      row.validBedsCount,
      row.occupiedBedsCount,
      row.vacantBedsCount,
      row.unavailableBedsCount + row.inactiveBedsCount,
      `${row.occupancyPercent}%`,
    ]),
    [],
    [
      'PROPERTY TOTALS',
      `${report.totals.buildingsCount} building(s)`,
      `${report.totals.roomsCount} room(s)`,
      report.totals.validBedsCount,
      report.totals.occupiedBedsCount,
      report.totals.vacantBedsCount,
      report.totals.unavailableBedsCount + report.totals.inactiveBedsCount,
      `${report.totals.occupancyPercent}%`,
    ],
  ];

  return {
    ok: true,
    fileName: `binro_${sanitizeFileNameSegment(ctx.propertyName)}_occupancy_${ctx.generatedDateIst}.csv`,
    title: 'Occupancy & Vacant-Bed Report',
    csvContent: serializeCsvRows(tableRows),
    rowCount: report.roomRows.length,
  };
}

export function buildActiveTenantRegisterCsv(params: {
  ctx: ReportCsvAuthAndIntegrityContext;
  report: ActiveTenantRegisterReportResult;
  includePhoneForOwner?: boolean;
  filterSummary?: string;
}): ReportCsvBuildOutcome {
  const gate = checkExportPermissionAndCompleteness(params.ctx);
  if (!gate.ok) {
    return gate;
  }

  const { report, ctx } = params;
  const includePhoneColumn =
    ctx.role === 'owner' && params.includePhoneForOwner === true;

  const reportingPeriod = `Active Stays Snapshot (${formatIsoDateToIndian(ctx.generatedDateIst)})${params.filterSummary ? ` · ${params.filterSummary}` : ''}`;

  const headers = [
    'Tenant Name',
    ...(includePhoneColumn ? ['Primary Phone'] : []),
    'Building',
    'Floor',
    'Room',
    'Bed',
    'Check-in Date',
    'Stay Status',
    'Rent Agreement Status',
    'Billing Cycle',
  ];

  const dataRows = report.rows.map((row) => [
    row.tenantName,
    ...(includePhoneColumn ? [row.tenantPhoneE164 ?? '—'] : []),
    row.buildingName,
    row.floorLabel,
    row.roomLabel,
    row.bedLabel,
    row.checkInDateLabel,
    row.stayStatus === 'active' ? 'Active' : row.stayStatus,
    row.agreementStatus === 'none'
      ? 'No Agreement'
      : row.agreementStatus.charAt(0).toUpperCase() + row.agreementStatus.slice(1),
    row.agreementBillingCycle
      ? row.agreementBillingCycle === 'monthly'
        ? 'Monthly'
        : 'Daily'
      : '—',
  ]);

  const tableRows: (string | number)[][] = [
    ...buildMetadataHeaderLines({
      title: 'Active Tenant & Stay Register',
      propertyName: ctx.propertyName,
      reportingPeriod,
      generatedDateIst: ctx.generatedDateIst,
    }),
    headers,
    ...dataRows,
    [],
    [
      'TOTAL ACTIVE STAYS',
      ...(includePhoneColumn ? [''] : []),
      `${report.activeStaysCount}`,
      `Active Agreements: ${report.withActiveAgreementCount}`,
      `Draft: ${report.withDraftAgreementCount}`,
      `No Agreement: ${report.withoutAgreementCount}`,
    ],
  ];

  return {
    ok: true,
    fileName: `binro_${sanitizeFileNameSegment(ctx.propertyName)}_active_tenants_${ctx.generatedDateIst}.csv`,
    title: 'Active Tenant & Stay Register',
    csvContent: serializeCsvRows(tableRows),
    rowCount: report.rows.length,
  };
}

export function buildSecurityDepositRegisterCsv(params: {
  ctx: ReportCsvAuthAndIntegrityContext;
  report: SecurityDepositRegisterReportResult;
  filterSummary?: string;
}): ReportCsvBuildOutcome {
  const gate = checkExportPermissionAndCompleteness(params.ctx);
  if (!gate.ok) {
    return gate;
  }

  const { report, ctx } = params;
  const reportingPeriod = `Deposit Ledger Snapshot (${formatIsoDateToIndian(ctx.generatedDateIst)})${params.filterSummary ? ` · ${params.filterSummary}` : ''}`;

  const tableRows: (string | number)[][] = [
    ...buildMetadataHeaderLines({
      title: 'Security Deposit Register',
      propertyName: ctx.propertyName,
      reportingPeriod,
      generatedDateIst: ctx.generatedDateIst,
    }),
    [
      'Tenant Name',
      'Stay Location',
      'Settlement Status',
      'Expected Deposit (INR)',
      'Receipts (INR)',
      'Deductions (INR)',
      'Refunds (INR)',
      'Held Balance (INR)',
      'Remaining to Collect (INR)',
      'Relevant Date',
    ],
    ...report.rows.map((row) => [
      row.tenantName,
      row.stayLabel,
      row.status === 'open' ? 'Open' : 'Settled',
      row.expectedAmountPaise !== null
        ? formatCsvInrDecimal(row.expectedAmountPaise)
        : 'Not Specified',
      formatCsvInrDecimal(row.receiptTotalPaise),
      formatCsvInrDecimal(row.deductionTotalPaise),
      formatCsvInrDecimal(row.refundTotalPaise),
      formatCsvInrDecimal(row.heldBalancePaise),
      row.remainingToCollectPaise !== null
        ? formatCsvInrDecimal(row.remainingToCollectPaise)
        : '—',
      row.relevantDateLabel,
    ]),
    [],
    [
      'TOTALS',
      `${report.totalDepositsCount} deposit(s) (${report.openCount} open, ${report.settledCount} settled)`,
      '',
      formatCsvInrDecimal(report.totalExpectedPaise),
      formatCsvInrDecimal(report.totalReceiptsPaise),
      formatCsvInrDecimal(report.totalDeductionsPaise),
      formatCsvInrDecimal(report.totalRefundsPaise),
      formatCsvInrDecimal(report.totalHeldBalancePaise),
      formatCsvInrDecimal(report.totalRemainingToCollectPaise),
      '',
    ],
  ];

  return {
    ok: true,
    fileName: `binro_${sanitizeFileNameSegment(ctx.propertyName)}_security_deposits_${ctx.generatedDateIst}.csv`,
    title: 'Security Deposit Register',
    csvContent: serializeCsvRows(tableRows),
    rowCount: report.rows.length,
  };
}
