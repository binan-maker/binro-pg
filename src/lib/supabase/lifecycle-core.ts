import {
  AppStateAdapter,
  AppStateSubscriptionLike,
  NativeAppStateStatus,
} from './types';

export interface AutoRefreshClient {
  auth: {
    startAutoRefresh(): Promise<unknown>;
    stopAutoRefresh(): Promise<unknown>;
  };
}

export interface SupabaseLifecycleController {
  attach(client: AutoRefreshClient): () => void;
  detach(): void;
  isAttached(): boolean;
  flush(): Promise<void>;
}

/**
 * Creates a deduplicated, serialized AppState auto-refresh lifecycle controller.
 *
 * All asynchronous startAutoRefresh() / stopAutoRefresh() calls are queued
 * sequentially and reconciled against the latest AppState/attach epoch so rapid
 * active/background transitions, repeated attach calls, client replacement, or
 * detach() never overlap or leave refresh active in the wrong state.
 */
export function createSupabaseAppStateLifecycleController(
  appState: AppStateAdapter,
  isNativePlatform: boolean
): SupabaseLifecycleController {
  let subscription: AppStateSubscriptionLike | null = null;
  let activeClient: AutoRefreshClient | null = null;
  let desiredActive = false;
  let appliedActive: boolean | null = null;
  let epoch = 0;
  let transitionQueue: Promise<void> = Promise.resolve();

  function enqueue(task: () => Promise<void>): void {
    transitionQueue = transitionQueue.catch(() => undefined).then(task);
  }

  async function reconcile(
    targetClient: AutoRefreshClient,
    targetEpoch: number
  ): Promise<void> {
    while (targetEpoch === epoch && activeClient === targetClient) {
      const targetState = desiredActive;
      if (appliedActive === targetState) {
        return;
      }

      try {
        if (targetState) {
          await targetClient.auth.startAutoRefresh();
        } else {
          await targetClient.auth.stopAutoRefresh();
        }
      } catch {
        // Stop retrying automatically inside the transition loop on transient failure;
        // subsequent AppState events or detach() can still reconcile cleanly.
        return;
      }

      if (targetEpoch === epoch && activeClient === targetClient) {
        appliedActive = targetState;
      }
    }
  }

  function handleAppStateChange(nextState: NativeAppStateStatus | string): void {
    if (!activeClient) {
      return;
    }

    desiredActive = nextState === 'active';
    const targetClient = activeClient;
    const targetEpoch = epoch;
    enqueue(() => reconcile(targetClient, targetEpoch));
  }

  function detach(): void {
    if (subscription) {
      subscription.remove();
      subscription = null;
    }

    const clientToStop = activeClient;
    activeClient = null;
    desiredActive = false;
    appliedActive = null;
    epoch += 1;

    if (clientToStop) {
      enqueue(async () => {
        try {
          await clientToStop.auth.stopAutoRefresh();
        } catch {
          // Best-effort shutdown on detach/replacement.
        }
      });
    }
  }

  function attach(client: AutoRefreshClient): () => void {
    if (!isNativePlatform) {
      return () => undefined;
    }

    if (subscription && activeClient === client) {
      return detach;
    }

    if (activeClient !== null) {
      detach();
    } else if (subscription) {
      subscription.remove();
      subscription = null;
    }

    epoch += 1;
    const targetEpoch = epoch;
    activeClient = client;
    appliedActive = null;
    desiredActive = appState.currentState === 'active';

    subscription = appState.addEventListener('change', (state) => {
      handleAppStateChange(state);
    });

    enqueue(() => reconcile(client, targetEpoch));

    return detach;
  }

  return {
    attach,
    detach,
    isAttached: () => subscription !== null,
    flush: () => transitionQueue,
  };
}
