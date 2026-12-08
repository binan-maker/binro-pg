import {
  useCallback,
  useContext,
  useMemo,
  useSyncExternalStore,
} from 'react';

import { AccessContext } from './access-context-core';
import {
  type PropertyInvalidationBus,
  type PropertyInvalidationDomain,
  getSharedPropertyInvalidationBus,
} from './property-invalidation';

export interface UsePropertyInvalidationOptions {
  bus?: PropertyInvalidationBus;
  propertyId?: string | null;
  userId?: string | null;
}

export function usePropertyInvalidation(
  domains: readonly PropertyInvalidationDomain[],
  options?: UsePropertyInvalidationOptions
): number {
  const accessCtx = useContext(AccessContext);
  const bus = options?.bus ?? getSharedPropertyInvalidationBus();
  const activePropertyId =
    options?.propertyId !== undefined
      ? options.propertyId
      : (accessCtx?.activeProperty?.id ?? null);
  const activeUserId =
    options?.userId !== undefined
      ? options.userId
      : (accessCtx?.userId ?? null);

  const domainKey = domains.join(',');
  const domainList = useMemo(
    () => (domainKey ? (domainKey.split(',') as PropertyInvalidationDomain[]) : []),
    [domainKey]
  );

  const subscribe = useCallback(
    (onStoreChange: () => void) => {
      if (!activePropertyId || !activeUserId || domainList.length === 0) {
        return () => {};
      }
      const domainSet = new Set(domainList);
      return bus.subscribe((event) => {
        if (
          event.propertyId !== activePropertyId ||
          event.userId !== activeUserId
        ) {
          return;
        }
        if (!event.domains.some((domain) => domainSet.has(domain))) {
          return;
        }
        onStoreChange();
      });
    },
    [bus, activePropertyId, activeUserId, domainList]
  );

  const getSnapshot = useCallback(
    () => bus.getDomainsVersion(activePropertyId, domainList),
    [bus, activePropertyId, domainList]
  );

  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
