import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import {
  type PropertyInvalidationBus,
  attachPropertyInvalidationSubscriber,
} from '@/features/access/property-invalidation';

import {
  createHomeController,
  createInitialHomeSnapshot,
  type HomeController,
} from './home-controller';
import type {
  HomeAccessSyncInput,
  HomeClientResolverResult,
  HomeDashboardSnapshot,
} from './types';

export interface HomeContextValue extends HomeDashboardSnapshot {
  loadDashboard: () => Promise<void>;
  refreshDashboard: () => Promise<void>;
}

export const HomeContext = createContext<HomeContextValue | null>(null);

const INITIAL_HOME_SNAPSHOT: HomeDashboardSnapshot = createInitialHomeSnapshot();

export interface HomeProviderBaseProps {
  access: HomeAccessSyncInput;
  resolveClient: () => HomeClientResolverResult;
  getTodayIst: () => string;
  invalidationBus?: PropertyInvalidationBus;
  children?: ReactNode;
}

export function HomeProviderBase({
  access,
  resolveClient,
  getTodayIst,
  invalidationBus,
  children,
}: HomeProviderBaseProps) {
  const controllerRef = useRef<HomeController | null>(null);
  const [snapshot, setSnapshot] = useState<HomeDashboardSnapshot>(
    INITIAL_HOME_SNAPSHOT
  );

  useEffect(() => {
    let active = true;
    const controller = createHomeController({
      resolveClient,
      getTodayIst,
    });
    controllerRef.current = controller;

    const unsubscribe = controller.subscribe(() => {
      setSnapshot(controller.getSnapshot());
    });

    void Promise.resolve().then(() => {
      if (active && controllerRef.current === controller) {
        setSnapshot(controller.getSnapshot());
      }
    });

    return () => {
      active = false;
      unsubscribe();
      controller.dispose();
      if (controllerRef.current === controller) {
        controllerRef.current = null;
      }
    };
  }, [resolveClient, getTodayIst]);

  useEffect(() => {
    controllerRef.current?.syncAccess({
      userId: access.userId,
      activePropertyId: access.activePropertyId,
      activeRole: access.activeRole,
      propertyStatus: access.propertyStatus,
      isAccessResolving: access.isAccessResolving,
    });
  }, [
    access.userId,
    access.activePropertyId,
    access.activeRole,
    access.propertyStatus,
    access.isAccessResolving,
    resolveClient,
    getTodayIst,
  ]);

  useEffect(() => {
    if (
      !invalidationBus ||
      access.isAccessResolving ||
      !access.userId ||
      !access.activePropertyId ||
      (access.activeRole !== 'owner' && access.activeRole !== 'warden')
    ) {
      return;
    }

    return attachPropertyInvalidationSubscriber({
      bus: invalidationBus,
      userId: access.userId,
      propertyId: access.activePropertyId,
      targetDomains: [
        'structure',
        'tenants',
        'stays',
        'agreements',
        'payments',
        'deposits',
        'property',
        'home',
      ],
      onInvalidate: async () => {
        await controllerRef.current?.refreshLoadedViewsAfterExternalChange();
      },
    });
  }, [
    invalidationBus,
    access.userId,
    access.activePropertyId,
    access.activeRole,
    access.isAccessResolving,
  ]);

  const loadDashboard = useCallback(async () => {
    await controllerRef.current?.loadDashboard();
  }, []);

  const refreshDashboard = useCallback(async () => {
    await controllerRef.current?.refreshDashboard();
  }, []);

  const value = useMemo<HomeContextValue>(
    () => ({
      ...snapshot,
      loadDashboard,
      refreshDashboard,
    }),
    [snapshot, loadDashboard, refreshDashboard]
  );

  return <HomeContext.Provider value={value}>{children}</HomeContext.Provider>;
}

export function useHome(): HomeContextValue {
  const ctx = useContext(HomeContext);
  if (!ctx) {
    throw new Error('useHome must be used within a HomeProvider.');
  }
  return ctx;
}

export function useOptionalHome(): HomeContextValue | null {
  return useContext(HomeContext);
}
