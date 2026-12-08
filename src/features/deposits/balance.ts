import { addPaiseSafe } from '@/features/financial/paise';

import type {
  DepositBalanceSummary,
  PersistedDepositTransaction,
  PersistedSecurityDeposit,
  PropertyDepositCardItem,
  PropertyDepositSummaryTotals,
  SecurityDepositStatus,
} from './types';

function assertDepositPaise(
  value: number,
  label: string,
  positiveOnly: boolean
): void {
  if (
    typeof value !== 'number' ||
    !Number.isSafeInteger(value) ||
    (positiveOnly ? value <= 0 : value < 0)
  ) {
    throw new RangeError(
      `${label} must be a ${positiveOnly ? 'positive' : 'non-negative'} safe integer in paise.`
    );
  }
}

function sumBigInt(values: readonly number[]): number {
  let total = 0n;
  for (const v of values) {
    assertDepositPaise(v, 'Deposit transaction amount', true);
    total += BigInt(v);
  }
  if (total < 0n || total > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new RangeError('Deposit paise sum exceeded safe integer bounds.');
  }
  return Number(total);
}

/**
 * Pure integer-paise calculation for a single security deposit.
 * Only `posted` transactions affect held balance; `reversed` entries are excluded
 * from financial totals and tracked separately for counts and audit transparency.
 */
export function computeDepositBalanceSummary(params: {
  deposit: Pick<
    PersistedSecurityDeposit,
    'id' | 'status' | 'expectedAmountPaise'
  >;
  transactions: readonly Pick<
    PersistedDepositTransaction,
    'depositId' | 'transactionType' | 'amountPaise' | 'status'
  >[];
}): DepositBalanceSummary {
  const { deposit, transactions } = params;

  const receiptAmounts: number[] = [];
  const deductionAmounts: number[] = [];
  const refundAmounts: number[] = [];
  const reversedAmounts: number[] = [];
  let totalCount = 0;

  for (const txn of transactions) {
    if (txn.depositId !== deposit.id) {
      continue;
    }
    totalCount += 1;
    if (txn.status === 'reversed') {
      reversedAmounts.push(txn.amountPaise);
      continue;
    }
    if (txn.transactionType === 'receipt') {
      receiptAmounts.push(txn.amountPaise);
    } else if (txn.transactionType === 'deduction') {
      deductionAmounts.push(txn.amountPaise);
    } else if (txn.transactionType === 'refund') {
      refundAmounts.push(txn.amountPaise);
    }
  }

  const receiptTotalPaise = sumBigInt(receiptAmounts);
  const deductionTotalPaise = sumBigInt(deductionAmounts);
  const refundTotalPaise = sumBigInt(refundAmounts);
  const reversedTotalPaise = sumBigInt(reversedAmounts);

  const rawHeld =
    BigInt(receiptTotalPaise) -
    BigInt(deductionTotalPaise) -
    BigInt(refundTotalPaise);

  const isHeldBalanceConsistent =
    rawHeld >= 0n && rawHeld <= BigInt(Number.MAX_SAFE_INTEGER);
  const heldBalancePaise =
    rawHeld >= 0n && rawHeld <= BigInt(Number.MAX_SAFE_INTEGER)
      ? Number(rawHeld)
      : 0;

  let remainingToCollectPaise: number | null = null;
  let excessOverExpectedPaise = 0;
  if (deposit.expectedAmountPaise !== null) {
    assertDepositPaise(
      deposit.expectedAmountPaise,
      'Expected deposit amount',
      false
    );
    const diff = BigInt(deposit.expectedAmountPaise) - BigInt(receiptTotalPaise);
    if (diff >= 0n) {
      remainingToCollectPaise = Number(diff);
      excessOverExpectedPaise = 0;
    } else {
      remainingToCollectPaise = 0;
      excessOverExpectedPaise = Number(-diff);
    }
  }

  const canSettle =
    deposit.status === 'open' && isHeldBalanceConsistent && heldBalancePaise === 0;

  return {
    depositId: deposit.id,
    status: deposit.status,
    expectedAmountPaise: deposit.expectedAmountPaise,
    receiptTotalPaise,
    deductionTotalPaise,
    refundTotalPaise,
    heldBalancePaise,
    reversedTotalPaise,
    postedReceiptCount: receiptAmounts.length,
    postedDeductionCount: deductionAmounts.length,
    postedRefundCount: refundAmounts.length,
    reversedTransactionCount: reversedAmounts.length,
    totalTransactionCount: totalCount,
    remainingToCollectPaise,
    excessOverExpectedPaise,
    canSettle,
    isHeldBalanceConsistent,
  };
}

export function computePropertyDepositSummaryTotals(params: {
  items: readonly Pick<PropertyDepositCardItem, 'deposit' | 'balance'>[];
  isTruncated?: boolean;
}): PropertyDepositSummaryTotals {
  let openCount = 0;
  let settledCount = 0;
  let totalExpectedPaise = 0;
  let totalHeldBalancePaise = 0;
  let totalReceiptsPaise = 0;
  let totalDeductionsPaise = 0;
  let totalRefundsPaise = 0;
  let openWithPositiveHeldCount = 0;
  let openWithZeroHeldCount = 0;

  for (const item of params.items) {
    const status: SecurityDepositStatus = item.deposit.status;
    if (status === 'open') {
      openCount += 1;
      if (item.balance.heldBalancePaise > 0) {
        openWithPositiveHeldCount += 1;
      } else {
        openWithZeroHeldCount += 1;
      }
    } else {
      settledCount += 1;
    }

    if (item.deposit.expectedAmountPaise !== null) {
      totalExpectedPaise = addPaiseSafe([
        totalExpectedPaise,
        item.deposit.expectedAmountPaise,
      ]);
    }
    totalHeldBalancePaise = addPaiseSafe([
      totalHeldBalancePaise,
      item.balance.heldBalancePaise,
    ]);
    totalReceiptsPaise = addPaiseSafe([
      totalReceiptsPaise,
      item.balance.receiptTotalPaise,
    ]);
    totalDeductionsPaise = addPaiseSafe([
      totalDeductionsPaise,
      item.balance.deductionTotalPaise,
    ]);
    totalRefundsPaise = addPaiseSafe([
      totalRefundsPaise,
      item.balance.refundTotalPaise,
    ]);
  }

  return {
    openCount,
    settledCount,
    totalDepositsCount: params.items.length,
    totalExpectedPaise,
    totalHeldBalancePaise,
    totalReceiptsPaise,
    totalDeductionsPaise,
    totalRefundsPaise,
    openWithPositiveHeldCount,
    openWithZeroHeldCount,
    isTruncated: Boolean(params.isTruncated),
  };
}
