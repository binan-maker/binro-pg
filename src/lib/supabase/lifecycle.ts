import { AppState, Platform } from 'react-native';

import {
  createSupabaseAppStateLifecycleController,
  type AutoRefreshClient,
  type SupabaseLifecycleController,
} from './lifecycle-core';
import { TypedSupabaseClient } from './types';

export {
  createSupabaseAppStateLifecycleController,
  type AutoRefreshClient,
  type SupabaseLifecycleController,
};

const defaultLifecycleController = createSupabaseAppStateLifecycleController(
  AppState,
  Platform.OS !== 'web'
);

export function attachSupabaseAppStateLifecycle(
  client: TypedSupabaseClient
): () => void {
  return defaultLifecycleController.attach(client);
}

export function detachSupabaseAppStateLifecycle(): void {
  defaultLifecycleController.detach();
}

export function isSupabaseAppStateLifecycleAttached(): boolean {
  return defaultLifecycleController.isAttached();
}
