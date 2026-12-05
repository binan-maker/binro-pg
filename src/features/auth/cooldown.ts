export const OTP_RESEND_COOLDOWN_SECONDS = 60;
export const OTP_RESEND_COOLDOWN_MS = OTP_RESEND_COOLDOWN_SECONDS * 1000;

/**
 * Computes the wall-clock timestamp when a resend cooldown expires.
 * This client-side cooldown prevents premature UI retries across foreground/background
 * transitions and complements (but does not replace) Supabase server-side rate limits.
 */
export function createCooldownDeadline(
  nowMs: number = Date.now(),
  durationMs: number = OTP_RESEND_COOLDOWN_MS
): number {
  return nowMs + Math.max(0, durationMs);
}

/**
 * Calculates remaining cooldown seconds from a target expiration timestamp.
 * Using a fixed deadline ensures background suspension cannot cause early resend.
 */
export function getRemainingCooldownSeconds(
  cooldownEndsAtMs: number | null,
  nowMs: number = Date.now()
): number {
  if (cooldownEndsAtMs === null) {
    return 0;
  }

  const remainingMs = cooldownEndsAtMs - nowMs;
  if (remainingMs <= 0) {
    return 0;
  }

  return Math.ceil(remainingMs / 1000);
}

export function isCooldownActive(
  cooldownEndsAtMs: number | null,
  nowMs: number = Date.now()
): boolean {
  return getRemainingCooldownSeconds(cooldownEndsAtMs, nowMs) > 0;
}
