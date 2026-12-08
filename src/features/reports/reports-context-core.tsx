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
  createInitialReportsSnapshot,
  createReportsController,
  type ReportsController,
} from './reports-controller';
import type {
  ReportsAccessSyncInput,
  ReportsClientResolverResult,
  ReportsSnapshot,
} from './types';

export interface ReportsContextValue extends ReportsSnapshot {
  loadReports: () => Promise<void>;
  refreshReports: () => Promise<void>;
}

export const ReportsContext = createContext<ReportsContextValue | null>(null);

const INITIAL_REPORTS_SNAPSHOT: ReportsSnapshot =
  createInitialReportsSnapshot();

export interface ReportsProviderBaseProps {
  access: ReportsAccessSyncInput;
  resolveClient: () => ReportsClientResolverResult;
  getTodayIst: () => string;
  invalidationBus?: PropertyInvalidationBus;
  children?: ReactNode;
}

export function ReportsProviderBase({
  access,
  resolveClient,
  getTodayIst,
  invalidationBus,
  children,
}: ReportsProviderBaseProps) {
  const controllerRef = useRef<ReportsController | null>(null);
  const [snapshot, setSnapshot] = useState<ReportsSnapshot>(
    INITIAL_REPORTS_SNAPSHOT
  );

  useEffect(() => {
    let active = true;
    const controller = createReportsController({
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
      activePropertyName: access.activePropertyName,
      activeRole: access.activeRole,
      propertyStatus: access.propertyStatus,
      isAccessResolving: access.isAccessResolving,
    });
  }, [
    access.userId,
    access.activePropertyId,
    access.activePropertyName,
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

  const loadReports = useCallback(async () => {
    await controllerRef.current?.loadReports();
  }, []);

  const refreshReports = useCallback(async () => {
    await controllerRef.current?.refreshReports();
  }, []);

  const value = useMemo<ReportsContextValue>(
    () => ({
      ...snapshot,
      loadReports,
      refreshReports,
    }),
    [snapshot, loadReports, refreshReports]
  );

  return (
    <ReportsContext.Provider value={value}>{children}</ReportsContext.Provider>
  );
}

export function useReports(): ReportsContextValue {
  const ctx = useContext(ReportsContext);
  if (!ctx) {
    throw new Error('useReports must be used within a ReportsProvider.');
  }
  return ctx;
}

export function useOptionalReports(): ReportsContextValue | null {
  return useContext(ReportsContext);
}
