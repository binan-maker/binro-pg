import { normalizeIndianPhoneNumber } from './phone';

export const AUTH_CONSENT_CATEGORY = 'auth_otp_terms_privacy' as const;
export const AUTH_TERMS_VERSION = '2026-12-v1';
export const AUTH_PRIVACY_VERSION = '2026-12-v1';

export type LegalDocumentType = 'terms' | 'privacy';

export interface LegalDocumentSection {
  heading: string;
  body: string;
}

export interface LegalDocumentContent {
  type: LegalDocumentType;
  title: string;
  version: string;
  summary: string;
  sections: readonly LegalDocumentSection[];
}

export const LEGAL_DOCUMENT_CONTENT: Record<LegalDocumentType, LegalDocumentContent> = {
  terms: {
    type: 'terms',
    title: 'Terms of Service',
    version: AUTH_TERMS_VERSION,
    summary:
      'These terms govern access to and use of the BinRo PG management platform for PG owners and authorized wardens.',
    sections: [
      {
        heading: '1. Account & Phone Verification',
        body: 'Access to BinRo PG requires verification of your Indian mobile number (+91) via SMS OTP. Owners establish their property workspace after verification; wardens join only through a valid, owner-issued property invitation.',
      },
      {
        heading: '2. Property & Tenant Operations',
        body: 'You are responsible for ensuring that tenant profiles, stay records, rent agreements, payment logs, and security deposit entries recorded in your property workspace are accurate and lawful.',
      },
      {
        heading: '3. Authorized Access & Security',
        body: 'Do not share OTP codes or warden invitation links with unauthorized individuals. Property owners may revoke or adjust warden permissions at any time.',
      },
      {
        heading: '4. Auditability & Availability',
        body: 'Financial records, ownership transfers, and legal consent acceptances are logged with server timestamps to preserve operational integrity and dispute traceability.',
      },
    ],
  },
  privacy: {
    type: 'privacy',
    title: 'Privacy Policy',
    version: AUTH_PRIVACY_VERSION,
    summary:
      'How BinRo PG collects, stores, and protects mobile authentication and PG operational records.',
    sections: [
      {
        heading: '1. Authentication Data Collected',
        body: 'When you sign in, BinRo PG collects your mobile phone number, OTP verification status, and a timestamped record of your Terms of Service and Privacy Policy acceptance.',
      },
      {
        heading: '2. Operational Property Data',
        body: 'Property details, room/bed inventory, tenant records, rent billing schedules, and payment histories entered into BinRo PG are stored strictly within access-controlled property scopes.',
      },
      {
        heading: '3. Access Isolation',
        body: 'Database Row Level Security restricts access so property owners and active wardens can view only data belonging to their assigned properties. Public tenant logins are not created.',
      },
      {
        heading: '4. Session Security & Retention',
        body: 'Authentication sessions are stored using encrypted device storage where available. Consent acceptance records and audit trails are retained as immutable compliance records.',
      },
    ],
  },
};

export interface ConsentRpcErrorLike {
  message?: string;
  code?: string;
  status?: number;
}

export interface ConsentRpcClientLike {
  rpc(
    fn: string,
    params?: Record<string, unknown>
  ): Promise<{
    data: unknown;
    error: ConsentRpcErrorLike | null;
  }>;
}

export type ConsentClientResolverResult =
  | {
      ok: true;
      client: ConsentRpcClientLike;
    }
  | {
      ok: false;
      error: unknown;
      message: string;
    };

export type ConsentStorageMode = 'server_rpc' | 'deferred_rpc_unavailable';

export interface PendingConsentEvidence {
  consentId: string;
  claimSecret: string;
  phoneE164: string;
  consentCategory: string;
  termsVersion: string;
  privacyVersion: string;
  acceptedAt: string;
  expiresAt: string;
  storageMode: ConsentStorageMode;
}

export interface LinkedConsentRecord {
  consentRecordId: string;
  consentAttemptId: string;
  authUserId: string;
  consentCategory: string;
  termsVersion: string;
  privacyVersion: string;
  preAuthAcceptedAt: string;
  linkedAt: string;
  idempotentReplay: boolean;
}

export type RecordPreAuthConsentOutcome =
  | {
      ok: true;
      evidence: PendingConsentEvidence;
    }
  | {
      ok: false;
      error: string;
    };

export type LinkVerifiedConsentOutcome =
  | {
      ok: true;
      skipped: boolean;
      record?: LinkedConsentRecord;
    }
  | {
      ok: false;
      error: string;
      isPermanentFailure: boolean;
    };

export interface RecordPreAuthConsentInput {
  phoneInput: string;
  accepted: boolean;
  platform?: 'android' | 'ios' | 'web';
}

export interface ConsentCoordinatorOptions {
  resolveClient: () => ConsentClientResolverResult;
}

export interface ConsentCoordinator {
  getPendingConsent(): PendingConsentEvidence | null;
  clearPendingConsent(): void;
  recordPreAuthConsent(
    input: RecordPreAuthConsentInput
  ): Promise<RecordPreAuthConsentOutcome>;
  linkPendingConsentForAuthenticatedUser(params: {
    userId: string;
    verifiedPhone?: string | null;
  }): Promise<LinkVerifiedConsentOutcome>;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }
  return value as Record<string, unknown>;
}

function readStringField(record: Record<string, unknown>, key: string): string | null {
  const val = record[key];
  return typeof val === 'string' && val.trim().length > 0 ? val : null;
}

export function isMissingConsentRpcError(error: unknown): boolean {
  const rec = asRecord(error);
  const message =
    typeof rec?.message === 'string' ? rec.message.toLowerCase() : '';
  const code = typeof rec?.code === 'string' ? rec.code.toLowerCase() : '';
  const status = typeof rec?.status === 'number' ? rec.status : null;

  if (code === 'pgrst202' || code === '42883' || status === 404) {
    return true;
  }

  return (
    message.includes('could not find the function') ||
    (message.includes('schema cache') && message.includes('function')) ||
    (message.includes('record_pre_auth_consent') &&
      message.includes('does not exist')) ||
    (message.includes('link_verified_auth_consent') &&
      message.includes('does not exist'))
  );
}

export function mapConsentRpcErrorToUserMessage(
  error: unknown,
  context: 'record' | 'link'
): { message: string; isPermanentFailure: boolean } {
  const rec = asRecord(error);
  const message =
    typeof rec?.message === 'string' ? rec.message.toLowerCase() : '';
  const code = typeof rec?.code === 'string' ? rec.code.toLowerCase() : '';
  const status = typeof rec?.status === 'number' ? rec.status : null;

  if (
    status === 429 ||
    message.includes('too many verification requests') ||
    message.includes('verification service is busy') ||
    message.includes('rate limit')
  ) {
    return {
      message: 'Too many OTP requests. Please wait a few minutes and try again.',
      isPermanentFailure: false,
    };
  }

  if (
    message.includes('network request failed') ||
    message.includes('failed to fetch') ||
    message.includes('network error') ||
    message.includes('timed out') ||
    message.includes('timeout')
  ) {
    return {
      message:
        'Unable to reach the verification service. Check your internet connection and try again.',
      isPermanentFailure: false,
    };
  }

  if (context === 'record') {
    if (message.includes('explicit acceptance')) {
      return {
        message: 'Please accept the Terms of Service & Privacy Policy to continue.',
        isPermanentFailure: true,
      };
    }
    if (message.includes('valid 10-digit indian mobile')) {
      return {
        message: 'Enter a valid 10-digit Indian mobile number.',
        isPermanentFailure: true,
      };
    }
    return {
      message: 'Unable to record consent right now. Please try again.',
      isPermanentFailure: false,
    };
  }

  if (
    code === '23514' ||
    code === '42501' ||
    message.includes('expired') ||
    message.includes('could not be verified') ||
    message.includes('another account') ||
    message.includes('does not match')
  ) {
    return {
      message: 'Unable to verify consent for this sign-in session.',
      isPermanentFailure: true,
    };
  }

  return {
    message: 'Unable to link consent record right now.',
    isPermanentFailure: false,
  };
}

export function createConsentCoordinator(
  options: ConsentCoordinatorOptions
): ConsentCoordinator {
  let pendingConsent: PendingConsentEvidence | null = null;
  let linkInFlight: Promise<LinkVerifiedConsentOutcome> | null = null;

  function clearPendingConsent(): void {
    pendingConsent = null;
  }

  async function recordPreAuthConsent(
    input: RecordPreAuthConsentInput
  ): Promise<RecordPreAuthConsentOutcome> {
    if (input.accepted !== true) {
      return {
        ok: false,
        error: 'Please accept the Terms of Service & Privacy Policy to continue.',
      };
    }

    const phoneValidation = normalizeIndianPhoneNumber(input.phoneInput);
    if (!phoneValidation.isValid) {
      return {
        ok: false,
        error: phoneValidation.error,
      };
    }

    const resolved = options.resolveClient();
    if (!resolved.ok) {
      return {
        ok: false,
        error: 'Authentication is not configured in this environment yet.',
      };
    }

    try {
      const { data, error } = await resolved.client.rpc(
        'record_pre_auth_consent',
        {
          p_phone: phoneValidation.e164,
          p_consent_accepted: true,
          p_terms_version: AUTH_TERMS_VERSION,
          p_privacy_version: AUTH_PRIVACY_VERSION,
          p_consent_category: AUTH_CONSENT_CATEGORY,
          p_platform: input.platform ?? null,
        }
      );

      if (error) {
        // If Stage 17 SQL migration has not yet been applied on the remote Supabase project,
        // avoid breaking OTP authentication; stage non-blocking local proof until migrated.
        if (isMissingConsentRpcError(error)) {
          if (typeof __DEV__ !== 'undefined' && __DEV__) {
            console.warn(
              '[BinRo Auth] record_pre_auth_consent RPC is not yet deployed on Supabase; proceeding without blocking OTP.'
            );
          }
          const nowIso = new Date().toISOString();
          const evidence: PendingConsentEvidence = {
            consentId: 'deferred_local',
            claimSecret: 'deferred_local',
            phoneE164: phoneValidation.e164,
            consentCategory: AUTH_CONSENT_CATEGORY,
            termsVersion: AUTH_TERMS_VERSION,
            privacyVersion: AUTH_PRIVACY_VERSION,
            acceptedAt: nowIso,
            expiresAt: new Date(Date.now() + 30 * 60_000).toISOString(),
            storageMode: 'deferred_rpc_unavailable',
          };
          pendingConsent = evidence;
          return { ok: true, evidence };
        }

        return {
          ok: false,
          error: mapConsentRpcErrorToUserMessage(error, 'record').message,
        };
      }

      const payload = asRecord(data);
      const consentId = payload ? readStringField(payload, 'consent_id') : null;
      const claimSecret = payload ? readStringField(payload, 'claim_secret') : null;
      const consentCategory =
        (payload && readStringField(payload, 'consent_category')) ??
        AUTH_CONSENT_CATEGORY;
      const termsVersion =
        (payload && readStringField(payload, 'terms_version')) ??
        AUTH_TERMS_VERSION;
      const privacyVersion =
        (payload && readStringField(payload, 'privacy_version')) ??
        AUTH_PRIVACY_VERSION;
      const acceptedAt =
        (payload && readStringField(payload, 'accepted_at')) ??
        new Date().toISOString();
      const expiresAt =
        (payload && readStringField(payload, 'expires_at')) ??
        new Date(Date.now() + 30 * 60_000).toISOString();

      if (!consentId || !claimSecret) {
        return {
          ok: false,
          error: 'Unable to record consent right now. Please try again.',
        };
      }

      const evidence: PendingConsentEvidence = {
        consentId,
        claimSecret,
        phoneE164: phoneValidation.e164,
        consentCategory,
        termsVersion,
        privacyVersion,
        acceptedAt,
        expiresAt,
        storageMode: 'server_rpc',
      };
      pendingConsent = evidence;

      return {
        ok: true,
        evidence,
      };
    } catch (error) {
      if (isMissingConsentRpcError(error)) {
        const nowIso = new Date().toISOString();
        const evidence: PendingConsentEvidence = {
          consentId: 'deferred_local',
          claimSecret: 'deferred_local',
          phoneE164: phoneValidation.e164,
          consentCategory: AUTH_CONSENT_CATEGORY,
          termsVersion: AUTH_TERMS_VERSION,
          privacyVersion: AUTH_PRIVACY_VERSION,
          acceptedAt: nowIso,
          expiresAt: new Date(Date.now() + 30 * 60_000).toISOString(),
          storageMode: 'deferred_rpc_unavailable',
        };
        pendingConsent = evidence;
        return { ok: true, evidence };
      }

      return {
        ok: false,
        error: mapConsentRpcErrorToUserMessage(error, 'record').message,
      };
    }
  }

  async function linkPendingConsentForAuthenticatedUser(params: {
    userId: string;
    verifiedPhone?: string | null;
  }): Promise<LinkVerifiedConsentOutcome> {
    if (!pendingConsent) {
      return { ok: true, skipped: true };
    }

    const activeEvidence = pendingConsent;
    if (activeEvidence.storageMode === 'deferred_rpc_unavailable') {
      pendingConsent = null;
      return { ok: true, skipped: true };
    }

    if (params.verifiedPhone) {
      const normalized = normalizeIndianPhoneNumber(params.verifiedPhone);
      if (normalized.isValid && normalized.e164 !== activeEvidence.phoneE164) {
        // Different verified account/phone than the pending pre-auth consent; clear stale proof.
        pendingConsent = null;
        return { ok: true, skipped: true };
      }
    }

    if (linkInFlight) {
      return linkInFlight;
    }

    const resolved = options.resolveClient();
    if (!resolved.ok) {
      return {
        ok: false,
        error: 'Authentication is not configured in this environment yet.',
        isPermanentFailure: false,
      };
    }

    const runLink = async (): Promise<LinkVerifiedConsentOutcome> => {
      try {
        const { data, error } = await resolved.client.rpc(
          'link_verified_auth_consent',
          {
            p_consent_id: activeEvidence.consentId,
            p_claim_secret: activeEvidence.claimSecret,
          }
        );

        if (error) {
          if (isMissingConsentRpcError(error)) {
            if (pendingConsent?.consentId === activeEvidence.consentId) {
              pendingConsent = null;
            }
            return { ok: true, skipped: true };
          }
          const mapped = mapConsentRpcErrorToUserMessage(error, 'link');
          if (mapped.isPermanentFailure && pendingConsent?.consentId === activeEvidence.consentId) {
            pendingConsent = null;
          }
          return {
            ok: false,
            error: mapped.message,
            isPermanentFailure: mapped.isPermanentFailure,
          };
        }

        const payload = asRecord(data);
        const consentRecordId = payload
          ? readStringField(payload, 'consent_record_id')
          : null;

        if (pendingConsent?.consentId === activeEvidence.consentId) {
          pendingConsent = null;
        }

        return {
          ok: true,
          skipped: false,
          record: consentRecordId
            ? {
                consentRecordId,
                consentAttemptId:
                  (payload && readStringField(payload, 'consent_attempt_id')) ??
                  activeEvidence.consentId,
                authUserId:
                  (payload && readStringField(payload, 'auth_user_id')) ??
                  params.userId,
                consentCategory:
                  (payload && readStringField(payload, 'consent_category')) ??
                  activeEvidence.consentCategory,
                termsVersion:
                  (payload && readStringField(payload, 'terms_version')) ??
                  activeEvidence.termsVersion,
                privacyVersion:
                  (payload && readStringField(payload, 'privacy_version')) ??
                  activeEvidence.privacyVersion,
                preAuthAcceptedAt:
                  (payload && readStringField(payload, 'pre_auth_accepted_at')) ??
                  activeEvidence.acceptedAt,
                linkedAt:
                  (payload && readStringField(payload, 'linked_at')) ??
                  new Date().toISOString(),
                idempotentReplay: Boolean(payload?.idempotent_replay),
              }
            : undefined,
        };
      } catch (error) {
        const mapped = mapConsentRpcErrorToUserMessage(error, 'link');
        return {
          ok: false,
          error: mapped.message,
          isPermanentFailure: mapped.isPermanentFailure,
        };
      } finally {
        linkInFlight = null;
      }
    };

    linkInFlight = runLink();
    return linkInFlight;
  }

  return {
    getPendingConsent: () => pendingConsent,
    clearPendingConsent,
    recordPreAuthConsent,
    linkPendingConsentForAuthenticatedUser,
  };
}
