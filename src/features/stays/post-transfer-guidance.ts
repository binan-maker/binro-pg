import type { StayFinancialPrecheck, StayRecord } from './types';

export type PostTransferAgreementGuidanceStatus =
  | 'checking'
  | 'unavailable'
  | 'already_linked'
  | 'needs_owner_setup'
  | 'owner_required_readonly';

export interface PostTransferAgreementGuidance {
  status: PostTransferAgreementGuidanceStatus;
  badgeLabel: string;
  title: string;
  description: string;
  canShowCreateAgreementCta: boolean;
  existingAgreementCount: number;
}

export function resolvePostTransferAgreementGuidance(params: {
  newStay: Pick<StayRecord, 'id' | 'tenantId' | 'status'>;
  precheck: StayFinancialPrecheck | null;
  canManageRentAgreements: boolean;
}): PostTransferAgreementGuidance {
  const { newStay, precheck, canManageRentAgreements } = params;

  if (!precheck) {
    return {
      status: 'checking',
      badgeLabel: 'Checking',
      title: 'Checking New Stay Agreement Status...',
      description:
        'Your previous stay agreement and payment history stay preserved on the closed stay. Checking whether the new bed stay already has a rent agreement.',
      canShowCreateAgreementCta: false,
      existingAgreementCount: 0,
    };
  }

  if (precheck.status === 'unavailable') {
    return {
      status: 'unavailable',
      badgeLabel: 'Check Failed',
      title: 'Could Not Verify New Stay Agreement',
      description:
        'Your previous stay agreement and payment history remain intact and were not auto-cloned. Retry checking the new stay or open the tenant profile to review agreements.',
      canShowCreateAgreementCta: false,
      existingAgreementCount: 0,
    };
  }

  const liveOrDraftAgreements = precheck.agreements.filter(
    (agr) => agr.status === 'active' || agr.status === 'draft'
  );

  if (liveOrDraftAgreements.length > 0) {
    return {
      status: 'already_linked',
      badgeLabel: 'Linked',
      title: 'New Stay Already Has a Rent Agreement',
      description:
        'An active or draft agreement is already linked to this transferred stay. Your prior stay agreement and payments remain separate.',
      canShowCreateAgreementCta: false,
      existingAgreementCount: liveOrDraftAgreements.length,
    };
  }

  if (newStay.status === 'active' && canManageRentAgreements) {
    return {
      status: 'needs_owner_setup',
      badgeLabel: 'Optional Next Step',
      title: 'Set Up Rent Agreement for New Stay',
      description:
        'Your previous stay agreement and payment history are preserved on the closed stay and were not copied automatically. Create a new agreement for this transferred stay if rent terms should apply on the new bed.',
      canShowCreateAgreementCta: true,
      existingAgreementCount: 0,
    };
  }

  return {
    status: 'owner_required_readonly',
    badgeLabel: 'Owner Action',
    title: 'New Stay Has No Rent Agreement Yet',
    description:
      'Your previous stay agreement and payment history are preserved on the closed stay and were not copied automatically. Only the active property owner can create a rent agreement for the new stay.',
    canShowCreateAgreementCta: false,
    existingAgreementCount: 0,
  };
}
