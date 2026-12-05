import { formatIndianPhoneDisplay } from '@/features/auth/phone';
import { formatIndianDate } from '@/utils/format';

import { BINRO_APP_SCHEME, buildWardenInvitationDeepLink } from './links';
import type { CreatedWardenInvitation, ShareableInvitationSummary } from './types';

export interface ShareAdapterLike {
  share(content: { title?: string; message: string }): Promise<{
    action: string;
  }>;
}

export type ShareInvitationOutcome =
  | {
      status: 'shared';
    }
  | {
      status: 'dismissed';
    }
  | {
      status: 'unavailable';
      error: string;
    };

export function formatInvitationDateTime(isoTimestamp: string): string {
  const date = new Date(isoTimestamp);
  if (Number.isNaN(date.getTime())) {
    return '—';
  }

  const datePart = formatIndianDate(date);
  try {
    const timePart = new Intl.DateTimeFormat('en-IN', {
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    }).format(date);
    return `${datePart}, ${timePart}`;
  } catch {
    const hours = String(date.getHours()).padStart(2, '0');
    const minutes = String(date.getMinutes()).padStart(2, '0');
    return `${datePart}, ${hours}:${minutes}`;
  }
}

export function buildWardenInvitationShareable(params: {
  created: CreatedWardenInvitation;
  propertyName: string;
  scheme?: string;
}): ShareableInvitationSummary {
  const deepLink = buildWardenInvitationDeepLink(
    params.created.token,
    params.scheme ?? BINRO_APP_SCHEME
  );
  const cleanPropertyName = params.propertyName.trim() || 'your PG property';
  const phoneDisplay = formatIndianPhoneDisplay(params.created.invitedPhoneE164);
  const expiresDisplay = formatInvitationDateTime(params.created.expiresAt);

  const shareMessage = [
    `You have been invited as a Warden for ${cleanPropertyName} on BinRo PG.`,
    `Open this invitation link on your phone and sign in with ${phoneDisplay}:`,
    deepLink,
    `This invitation expires on ${expiresDisplay}.`,
  ].join('\n\n');

  return {
    invitationId: params.created.invitationId,
    propertyId: params.created.propertyId,
    propertyName: cleanPropertyName,
    invitedPhoneE164: params.created.invitedPhoneE164,
    createdAt: params.created.createdAt,
    expiresAt: params.created.expiresAt,
    deepLink,
    shareMessage,
  };
}

export async function shareWardenInvitationMessage(
  shareable: Pick<ShareableInvitationSummary, 'propertyName' | 'shareMessage'>,
  shareAdapter?: ShareAdapterLike
): Promise<ShareInvitationOutcome> {
  let adapter = shareAdapter;
  if (!adapter) {
    const reactNative = await import('react-native');
    adapter = reactNative.Share;
  }

  if (!adapter || typeof adapter.share !== 'function') {
    return {
      status: 'unavailable',
      error: 'Sharing is not available on this device.',
    };
  }

  try {
    const result = await adapter.share({
      title: `BinRo PG Warden Invitation · ${shareable.propertyName}`,
      message: shareable.shareMessage,
    });

    if (result?.action === 'dismissedAction') {
      return { status: 'dismissed' };
    }

    return { status: 'shared' };
  } catch {
    return {
      status: 'unavailable',
      error: 'Unable to open the share sheet right now. Please try again.',
    };
  }
}
