import type { StageTokenResult } from './types';

export const BINRO_APP_SCHEME = 'binro-pg';
export const MAX_INVITATION_TOKEN_LENGTH = 256;
export const CANONICAL_WARDEN_TOKEN_REGEX = /^binro_inv_[0-9a-f]{64}$/;

const CONTROL_CHAR_REGEX = /[\u0000-\u001F\u007F]/;
const WHITESPACE_REGEX = /\s/;

export type TokenExtractionOutcome =
  | {
      ok: true;
      token: string;
    }
  | {
      ok: false;
      error: string;
    };

function safeDecodeURIComponent(value: string): string | null {
  try {
    return decodeURIComponent(value);
  } catch {
    return null;
  }
}

function validateExtractedTokenCandidate(rawCandidate: string): TokenExtractionOutcome {
  const trimmed = rawCandidate.trim();

  if (trimmed.length === 0) {
    return {
      ok: false,
      error: 'Enter or open a valid warden invitation link.',
    };
  }

  if (CONTROL_CHAR_REGEX.test(trimmed) || WHITESPACE_REGEX.test(trimmed)) {
    return {
      ok: false,
      error: 'This invitation link or token format is invalid.',
    };
  }

  if (trimmed.length > MAX_INVITATION_TOKEN_LENGTH) {
    return {
      ok: false,
      error: 'This invitation link or token is invalid.',
    };
  }

  return {
    ok: true,
    token: trimmed,
  };
}

function extractTokenFromInvitePath(pathname: string): string | null {
  const cleanedPath = pathname.replace(/\/+$/, '');
  const segments = cleanedPath.split('/').filter((segment) => segment.length > 0);
  if (segments.length === 0) {
    return null;
  }

  // Matches /invite/<token> or invite/<token> or binro-pg://invite/<token> (host='invite', path='/<token>')
  const inviteIndex = segments.findIndex(
    (segment) => segment.toLowerCase() === 'invite'
  );
  if (inviteIndex !== -1) {
    if (segments.length !== inviteIndex + 2) {
      return null;
    }
    return segments[inviteIndex + 1] ?? null;
  }

  if (segments.length === 1) {
    return segments[0] ?? null;
  }

  return null;
}

/**
 * Extracts and sanitizes a warden invitation token from:
 * - binro-pg://invite/<token>
 * - binro-pg://invite?token=<token>
 * - https://.../invite/<token>
 * - /invite/<token>
 * - direct pasted token string
 *
 * Security: Never includes the raw input or token in returned error messages.
 */
export function extractInvitationToken(rawInput: string): TokenExtractionOutcome {
  if (typeof rawInput !== 'string') {
    return {
      ok: false,
      error: 'Enter or open a valid warden invitation link.',
    };
  }

  const trimmed = rawInput.trim();
  if (trimmed.length === 0) {
    return {
      ok: false,
      error: 'Enter or open a valid warden invitation link.',
    };
  }

  if (CONTROL_CHAR_REGEX.test(trimmed)) {
    return {
      ok: false,
      error: 'This invitation link or token format is invalid.',
    };
  }

  // Handle full URLs such as binro-pg://invite/<token> or https://.../invite/<token>
  if (trimmed.includes('://')) {
    const schemeMatch = /^([A-Za-z][A-Za-z0-9+.-]*):\/\//.exec(trimmed);
    const scheme = schemeMatch?.[1]?.toLowerCase() ?? '';
    if (scheme !== BINRO_APP_SCHEME && scheme !== 'https' && scheme !== 'http') {
      return {
        ok: false,
        error: 'This invitation link scheme is not supported.',
      };
    }

    let parsedUrl: URL;
    try {
      parsedUrl = new URL(trimmed);
    } catch {
      return {
        ok: false,
        error: 'This invitation link could not be read.',
      };
    }

    const queryToken = parsedUrl.searchParams.get('token');
    if (queryToken !== null) {
      const decodedQueryToken = safeDecodeURIComponent(queryToken);
      if (decodedQueryToken === null) {
        return {
          ok: false,
          error: 'This invitation link could not be read.',
        };
      }
      return validateExtractedTokenCandidate(decodedQueryToken);
    }

    // In custom schemes (binro-pg://invite/<token>), "invite" is parsed as hostname/host.
    const combinedSegments =
      scheme === BINRO_APP_SCHEME
        ? `/${parsedUrl.hostname}${parsedUrl.pathname}`
        : parsedUrl.pathname;

    if (
      scheme === BINRO_APP_SCHEME &&
      parsedUrl.hostname.toLowerCase() !== 'invite'
    ) {
      return {
        ok: false,
        error: 'This invitation link is not a valid BinRo PG warden invite.',
      };
    }

    const pathSegment = extractTokenFromInvitePath(combinedSegments);
    if (!pathSegment) {
      return {
        ok: false,
        error: 'This invitation link is missing its invitation token.',
      };
    }

    const decodedSegment = safeDecodeURIComponent(pathSegment);
    if (decodedSegment === null) {
      return {
        ok: false,
        error: 'This invitation link could not be read.',
      };
    }

    return validateExtractedTokenCandidate(decodedSegment);
  }

  // Handle relative paths like /invite/<token> or invite/<token>
  if (trimmed.startsWith('/invite/') || trimmed.startsWith('invite/')) {
    const withoutQuery = trimmed.split('?')[0]?.split('#')[0] ?? '';
    const pathSegment = extractTokenFromInvitePath(withoutQuery);
    if (!pathSegment) {
      return {
        ok: false,
        error: 'This invitation link is missing its invitation token.',
      };
    }
    const decodedSegment = safeDecodeURIComponent(pathSegment);
    if (decodedSegment === null) {
      return {
        ok: false,
        error: 'This invitation link could not be read.',
      };
    }
    return validateExtractedTokenCandidate(decodedSegment);
  }

  // Otherwise treat as direct token entry.
  const maybeDecoded = safeDecodeURIComponent(trimmed);
  if (maybeDecoded === null) {
    return validateExtractedTokenCandidate(trimmed);
  }
  return validateExtractedTokenCandidate(maybeDecoded);
}

export function buildWardenInvitationDeepLink(
  token: string,
  scheme = BINRO_APP_SCHEME
): string {
  const checked = validateExtractedTokenCandidate(token);
  if (!checked.ok) {
    throw new Error('Invalid invitation token.');
  }

  const normalizedScheme = scheme.trim() || BINRO_APP_SCHEME;
  return `${normalizedScheme}://invite/${encodeURIComponent(checked.token)}`;
}

export function toStageTokenResult(outcome: TokenExtractionOutcome): StageTokenResult {
  if (outcome.ok) {
    return { ok: true };
  }
  return { ok: false, error: outcome.error };
}
