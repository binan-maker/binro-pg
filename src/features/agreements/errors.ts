import {
  type ClassifiedFinancialError,
  type FinancialOperationKind,
  classifyAndMapFinancialError,
} from '@/features/financial';

export function classifyAndMapAgreementError(
  error: unknown,
  operation: FinancialOperationKind
): ClassifiedFinancialError {
  return classifyAndMapFinancialError(error, operation);
}
