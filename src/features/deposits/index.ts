export {
  DepositProvider,
  type DepositProviderProps,
  resolveSingletonDepositClient,
} from './DepositContext';
export {
  DepositProviderBase,
  type DepositContextValue,
  type DepositProviderBaseProps,
  useDeposits,
} from './deposit-context-core';
export {
  createDepositController,
  type DepositController,
} from './deposit-controller';
export {
  computeDepositBalanceSummary,
  computePropertyDepositSummaryTotals,
} from './balance';
export {
  classifyAndMapDepositError,
  type ClassifiedDepositError,
  type DepositOperationKind,
} from './errors';
export {
  buildPendingDepositReceiptStorageKey,
  clearPendingDepositReceipt,
  parsePersistedPendingDepositReceipt,
  readPendingDepositReceipt,
  writePendingDepositReceipt,
  type ClearPendingDepositReceiptResult,
  type PendingDepositReceiptPhase,
  type PersistedPendingDepositReceiptRecord,
  type ReadPendingDepositReceiptResult,
  type WritePendingDepositReceiptResult,
} from './pending-receipt-storage';
export {
  DEFAULT_DEPOSIT_OVERVIEW_PAGE_SIZE,
  DEFAULT_DEPOSIT_TRANSACTIONS_PAGE_SIZE,
  fetchActiveStaysWithoutDeposit,
  fetchDepositDetailBundle,
  fetchDepositPaymentMethods,
  fetchDepositTransactionHistoryPage,
  fetchPropertyDepositsOverviewPage,
  fetchStayDepositBundle,
  mapDepositTransactionRow,
  mapSecurityDepositRow,
  reconcileCreatedDepositByStay,
  reconcileDepositReceiptByIdempotencyKey,
  reconcileDepositSettlement,
  reconcileDepositTransactionReversal,
} from './repository';
export {
  createDepositDbClientFromSupabase,
  SECURITY_DEPOSIT_COLUMNS,
  SECURITY_DEPOSIT_TRANSACTION_COLUMNS,
} from './supabase-client-adapter';
export {
  DEPOSIT_IDEMPOTENCY_KEY_MAX_LENGTH,
  DEPOSIT_NOTES_MAX_LENGTH,
  DEPOSIT_REASON_MAX_LENGTH,
  DEPOSIT_REFERENCE_MAX_LENGTH,
  DEPOSIT_SETTLEMENT_NOTES_MAX_LENGTH,
  createCanonicalDepositReceiptSignature,
  generateDepositReceiptIdempotencyKey,
  normalizeDepositReason,
  normalizeDepositReference,
  normalizeOptionalDepositNotes,
  validateCreateDepositInput,
  validateRecordDepositDeductionInput,
  validateRecordDepositReceiptInput,
  validateRecordDepositRefundInput,
  validateReverseDepositTransactionInput,
  validateSettleDepositInput,
} from './validation';
export {
  DepositSummaryCard,
  getDepositStatusBadge,
  type DepositSummaryCardProps,
} from './components/DepositSummaryCard';
export {
  DepositTransactionRow,
  getDepositTransactionTypeBadge,
  type DepositTransactionRowProps,
} from './components/DepositTransactionRow';
export {
  DepositTransactionModal,
  type DepositTransactionModalProps,
} from './components/DepositTransactionModal';
export {
  SettleDepositModal,
  type SettleDepositModalProps,
} from './components/SettleDepositModal';
export {
  StayDepositSection,
  type StayDepositSectionProps,
} from './components/StayDepositSection';
export type * from './types';
