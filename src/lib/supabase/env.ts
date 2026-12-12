import {
  RawSupabaseEnv,
  SupabaseEnvIssue,
  SupabaseEnvValidationResult,
} from './types';

const LOCAL_DEV_HTTP_HOSTS = new Set(['localhost', '127.0.0.1', '10.0.2.2']);

function isPlaceholderValue(value: string): boolean {
  const lower = value.toLowerCase();
  return (
    lower.includes('your-project-ref') ||
    lower.includes('your-supabase-') ||
    lower === 'changeme' ||
    (lower.startsWith('<') && lower.endsWith('>'))
  );
}

function decodeBase64UrlSegment(segment: string): string | null {
  const normalized = segment.replace(/-/g, '+').replace(/_/g, '/');
  const paddingLength = (4 - (normalized.length % 4)) % 4;
  const padded = normalized + '='.repeat(paddingLength);

  if (typeof globalThis.atob === 'function') {
    try {
      return globalThis.atob(padded);
    } catch {
      return null;
    }
  }

  if (typeof Buffer !== 'undefined') {
    try {
      return Buffer.from(padded, 'base64').toString('utf8');
    } catch {
      return null;
    }
  }

  return null;
}

function readJwtPayloadClaims(
  key: string
): { role?: string; ref?: string } | null {
  const parts = key.split('.');
  if (parts.length !== 3) {
    return null;
  }

  const decodedPayload = decodeBase64UrlSegment(parts[1]);
  if (!decodedPayload) {
    return null;
  }

  try {
    const parsed: unknown = JSON.parse(decodedPayload);
    if (typeof parsed !== 'object' || parsed === null) {
      return null;
    }

    const role = Reflect.get(parsed, 'role');
    const ref = Reflect.get(parsed, 'ref');
    return {
      role: typeof role === 'string' ? role : undefined,
      ref: typeof ref === 'string' ? ref : undefined,
    };
  } catch {
    return null;
  }
}

function isServiceRoleJwt(key: string): boolean {
  return readJwtPayloadClaims(key)?.role === 'service_role';
}

function isSupabaseSecretKey(key: string): boolean {
  return key.toLowerCase().startsWith('sb_secret_');
}

export interface SupabaseConfigDiagnostics {
  host: string;
  protocol: string;
  isLocalHost: boolean;
  keyFormat: 'sb_publishable' | 'jwt-anon' | 'other';
  jwtProjectRefMismatch: boolean;
}

export function describeSupabaseConfigForDiagnostics(
  config: Pick<RawSupabaseEnv, never> & { url: string; anonKey: string }
): SupabaseConfigDiagnostics {
  let host = 'invalid';
  let protocol = 'unknown';
  let isLocalHost = false;

  try {
    const parsed = new URL(config.url);
    host = parsed.hostname.toLowerCase();
    protocol = parsed.protocol;
    isLocalHost = LOCAL_DEV_HTTP_HOSTS.has(host);
  } catch {
    // Keep fallback labels without throwing in diagnostics.
  }

  const claims = readJwtPayloadClaims(config.anonKey);
  const keyFormat: SupabaseConfigDiagnostics['keyFormat'] = config.anonKey
    .toLowerCase()
    .startsWith('sb_publishable_')
    ? 'sb_publishable'
    : claims?.role === 'anon'
      ? 'jwt-anon'
      : 'other';

  const jwtProjectRefMismatch = Boolean(
    claims?.ref &&
      host.endsWith('.supabase.co') &&
      host !== `${claims.ref.toLowerCase()}.supabase.co`
  );

  return {
    host,
    protocol,
    isLocalHost,
    keyFormat,
    jwtProjectRefMismatch,
  };
}

/**
 * Reads EXPO_PUBLIC_* variables using static property access so Expo's
 * Metro/Babel transformer can inline them reliably across native and web.
 */
export function readRuntimeSupabaseEnv(): RawSupabaseEnv {
  return {
    EXPO_PUBLIC_SUPABASE_URL: process.env.EXPO_PUBLIC_SUPABASE_URL,
    EXPO_PUBLIC_SUPABASE_ANON_KEY: process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY,
  };
}

export function validateSupabaseEnv(
  rawEnv: RawSupabaseEnv = readRuntimeSupabaseEnv()
): SupabaseEnvValidationResult {
  const issues: SupabaseEnvIssue[] = [];

  const rawUrl = rawEnv.EXPO_PUBLIC_SUPABASE_URL?.trim() ?? '';
  const rawAnonKey = rawEnv.EXPO_PUBLIC_SUPABASE_ANON_KEY?.trim() ?? '';

  let validatedUrl = '';
  let parsedHostname = '';
  if (!rawUrl) {
    issues.push({
      code: 'MISSING_SUPABASE_URL',
      variable: 'EXPO_PUBLIC_SUPABASE_URL',
      message: 'EXPO_PUBLIC_SUPABASE_URL is missing or empty.',
    });
  } else if (isPlaceholderValue(rawUrl)) {
    issues.push({
      code: 'INVALID_SUPABASE_URL',
      variable: 'EXPO_PUBLIC_SUPABASE_URL',
      message: 'EXPO_PUBLIC_SUPABASE_URL still contains a placeholder value.',
    });
  } else {
    try {
      const parsedUrl = new URL(rawUrl);
      const isHttps = parsedUrl.protocol === 'https:';
      const isAllowedLocalHttp =
        parsedUrl.protocol === 'http:' &&
        LOCAL_DEV_HTTP_HOSTS.has(parsedUrl.hostname.toLowerCase());
      const hasUnexpectedPath =
        parsedUrl.pathname !== '' && parsedUrl.pathname !== '/';

      if ((!isHttps && !isAllowedLocalHttp) || !parsedUrl.hostname) {
        issues.push({
          code: 'INVALID_SUPABASE_URL',
          variable: 'EXPO_PUBLIC_SUPABASE_URL',
          message:
            'EXPO_PUBLIC_SUPABASE_URL must use https:// (or http:// only for local Supabase hosts).',
        });
      } else if (hasUnexpectedPath || parsedUrl.search || parsedUrl.hash) {
        issues.push({
          code: 'INVALID_SUPABASE_URL',
          variable: 'EXPO_PUBLIC_SUPABASE_URL',
          message:
            'EXPO_PUBLIC_SUPABASE_URL must be the base project URL without a path, query string, or hash.',
        });
      } else {
        validatedUrl = rawUrl.replace(/\/+$/, '');
        parsedHostname = parsedUrl.hostname.toLowerCase();
      }
    } catch {
      issues.push({
        code: 'INVALID_SUPABASE_URL',
        variable: 'EXPO_PUBLIC_SUPABASE_URL',
        message: 'EXPO_PUBLIC_SUPABASE_URL is not a valid URL.',
      });
    }
  }

  if (!rawAnonKey) {
    issues.push({
      code: 'MISSING_SUPABASE_ANON_KEY',
      variable: 'EXPO_PUBLIC_SUPABASE_ANON_KEY',
      message: 'EXPO_PUBLIC_SUPABASE_ANON_KEY is missing or empty.',
    });
  } else if (isPlaceholderValue(rawAnonKey)) {
    issues.push({
      code: 'INVALID_SUPABASE_ANON_KEY',
      variable: 'EXPO_PUBLIC_SUPABASE_ANON_KEY',
      message:
        'EXPO_PUBLIC_SUPABASE_ANON_KEY still contains a placeholder value.',
    });
  } else if (/\s/.test(rawAnonKey)) {
    issues.push({
      code: 'INVALID_SUPABASE_ANON_KEY',
      variable: 'EXPO_PUBLIC_SUPABASE_ANON_KEY',
      message:
        'EXPO_PUBLIC_SUPABASE_ANON_KEY must not contain whitespace characters.',
    });
  } else if (isSupabaseSecretKey(rawAnonKey)) {
    issues.push({
      code: 'DISALLOWED_SECRET_KEY',
      variable: 'EXPO_PUBLIC_SUPABASE_ANON_KEY',
      message:
        'EXPO_PUBLIC_SUPABASE_ANON_KEY must never use a Supabase secret key (sb_secret_).',
    });
  } else if (isServiceRoleJwt(rawAnonKey)) {
    issues.push({
      code: 'DISALLOWED_SERVICE_ROLE_KEY',
      variable: 'EXPO_PUBLIC_SUPABASE_ANON_KEY',
      message:
        'EXPO_PUBLIC_SUPABASE_ANON_KEY must never use a Supabase service_role key.',
    });
  } else {
    const claims = readJwtPayloadClaims(rawAnonKey);
    if (
      claims?.ref &&
      parsedHostname.endsWith('.supabase.co') &&
      parsedHostname !== `${claims.ref.toLowerCase()}.supabase.co`
    ) {
      issues.push({
        code: 'INVALID_SUPABASE_ANON_KEY',
        variable: 'EXPO_PUBLIC_SUPABASE_ANON_KEY',
        message:
          'EXPO_PUBLIC_SUPABASE_ANON_KEY does not match the configured EXPO_PUBLIC_SUPABASE_URL project.',
      });
    }
  }

  if (issues.length > 0) {
    return {
      isValid: false,
      config: null,
      issues,
      message: issues.map((issue) => issue.message).join(' '),
    };
  }

  return {
    isValid: true,
    config: {
      url: validatedUrl,
      anonKey: rawAnonKey,
    },
    issues: [],
  };
}
