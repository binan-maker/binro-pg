import { z } from 'zod';

const CONTROL_CHARS_RE = /[\u0000-\u001F\u007F]/;

export const emailPasswordLoginSchema = z.object({
  email: z
    .string()
    .trim()
    .min(3, 'Enter your admin email address.')
    .max(254, 'Email address is too long.')
    .refine((value) => !CONTROL_CHARS_RE.test(value), {
      message: 'Email contains invalid characters.',
    })
    .pipe(z.email('Enter a valid email address.'))
    .transform((value) => value.toLowerCase()),
  password: z
    .string()
    .min(1, 'Enter your password.')
    .max(256, 'Password exceeds maximum length.'),
});

export function normalizeIndianPhoneE164(raw: string): string | null {
  const cleaned = raw.replace(/[\s\-()]/g, '');
  if (/^\+91[6-9]\d{9}$/.test(cleaned)) {
    return cleaned;
  }
  if (/^91[6-9]\d{9}$/.test(cleaned)) {
    return `+${cleaned}`;
  }
  if (/^[6-9]\d{9}$/.test(cleaned)) {
    return `+91${cleaned}`;
  }
  return null;
}

export const phoneOtpSendSchema = z.object({
  phone: z
    .string()
    .trim()
    .min(10, 'Enter a valid 10-digit Indian mobile number.')
    .max(20, 'Mobile number is too long.')
    .transform((value, ctx) => {
      const normalized = normalizeIndianPhoneE164(value);
      if (!normalized) {
        ctx.addIssue({
          code: 'custom',
          message: 'Enter a valid Indian mobile number (+91 followed by 10 digits).',
        });
        return z.NEVER;
      }
      return normalized;
    }),
});

export const phoneOtpVerifySchema = z.object({
  phone: phoneOtpSendSchema.shape.phone,
  token: z
    .string()
    .trim()
    .regex(/^\d{6}$/, 'Enter the 6-digit verification code.'),
});

export function sanitizeNextPath(rawNext: string | null | undefined): string {
  if (!rawNext) {
    return '/dashboard';
  }
  const trimmed = rawNext.trim();
  if (
    !trimmed.startsWith('/') ||
    trimmed.startsWith('//') ||
    trimmed.startsWith('/\\') ||
    CONTROL_CHARS_RE.test(trimmed)
  ) {
    return '/dashboard';
  }
  return trimmed;
}
