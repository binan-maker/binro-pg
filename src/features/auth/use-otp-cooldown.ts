import { useEffect, useState } from 'react';
import { AppState } from 'react-native';

import { getRemainingCooldownSeconds } from './cooldown';

/**
 * Tracks remaining OTP resend cooldown seconds from a timestamp deadline.
 * Automatically recalculates on interval ticks and AppState foreground transitions,
 * and cleans up all timers and listeners on unmount.
 */
export function useOtpCooldown(cooldownEndsAtMs: number | null): number {
  const [remainingSeconds, setRemainingSeconds] = useState<number>(() =>
    getRemainingCooldownSeconds(cooldownEndsAtMs)
  );

  useEffect(() => {
    const syncRemaining = () => {
      const next = getRemainingCooldownSeconds(cooldownEndsAtMs);
      setRemainingSeconds(next);
      return next;
    };

    const initialRemaining = syncRemaining();
    if (initialRemaining <= 0) {
      return undefined;
    }

    const intervalId = setInterval(() => {
      const next = syncRemaining();
      if (next <= 0) {
        clearInterval(intervalId);
      }
    }, 500);

    const appStateSubscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        syncRemaining();
      }
    });

    return () => {
      clearInterval(intervalId);
      appStateSubscription.remove();
    };
  }, [cooldownEndsAtMs]);

  return remainingSeconds;
}
