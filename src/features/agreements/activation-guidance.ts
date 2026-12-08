import type { AgreementBundle } from './types';

export type ActivationBillingGuidanceStatus =
  | 'not_applicable'
  | 'periods_already_exist'
  | 'zero_chargeable_same_day'
  | 'ready_to_generate'
  | 'owner_required_readonly';

export interface ActivationBillingGuidance {
  status: ActivationBillingGuidanceStatus;
  agreementId: string;
  calculatedPeriodCount: number;
  shouldPromptGeneration: boolean;
  canOwnerGenerate: boolean;
  title: string;
  description: string;
}

export function resolveActivationBillingGuidance(params: {
  bundle: Pick<AgreementBundle, 'agreement' | 'billingSummary'>;
  canManageRentAgreements: boolean;
}): ActivationBillingGuidance {
  const { bundle, canManageRentAgreements } = params;
  const { agreement, billingSummary } = bundle;

  if (agreement.status !== 'active' && agreement.status !== 'ended') {
    return {
      status: 'not_applicable',
      agreementId: agreement.id,
      calculatedPeriodCount: billingSummary.calculatedPeriodCount,
      shouldPromptGeneration: false,
      canOwnerGenerate: false,
      title: '',
      description: '',
    };
  }

  if (billingSummary.calculatedPeriodCount > 0) {
    return {
      status: 'periods_already_exist',
      agreementId: agreement.id,
      calculatedPeriodCount: billingSummary.calculatedPeriodCount,
      shouldPromptGeneration: false,
      canOwnerGenerate: false,
      title: 'Billing Periods Ready',
      description: `${billingSummary.calculatedPeriodCount} saved billing period${billingSummary.calculatedPeriodCount === 1 ? '' : 's'} already exist for this agreement.`,
    };
  }

  if (agreement.endDate !== null && agreement.endDate === agreement.startDate) {
    return {
      status: 'zero_chargeable_same_day',
      agreementId: agreement.id,
      calculatedPeriodCount: 0,
      shouldPromptGeneration: false,
      canOwnerGenerate: false,
      title: 'Zero Chargeable Days',
      description:
        'This agreement starts and ends on the same date, so no billing periods are required.',
    };
  }

  if (canManageRentAgreements) {
    return {
      status: 'ready_to_generate',
      agreementId: agreement.id,
      calculatedPeriodCount: 0,
      shouldPromptGeneration: true,
      canOwnerGenerate: true,
      title: 'Next Step: Generate Billing Periods',
      description:
        'This agreement is active with 0 saved billing periods. Preview the schedule and confirm billing period generation so rent dues and payment allocations can be tracked.',
    };
  }

  return {
    status: 'owner_required_readonly',
    agreementId: agreement.id,
    calculatedPeriodCount: 0,
    shouldPromptGeneration: false,
    canOwnerGenerate: false,
    title: 'Billing Periods Not Generated Yet',
    description:
      'This agreement has 0 saved billing periods. Only the active property owner can generate persisted billing periods.',
  };
}
