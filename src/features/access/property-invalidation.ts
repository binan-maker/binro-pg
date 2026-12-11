export type PropertyInvalidationDomain =
  | 'structure'
  | 'tenants'
  | 'stays'
  | 'agreements'
  | 'payments'
  | 'deposits'
  | 'home'
  | 'staff'
  | 'property';

export type PropertyInvalidationSource =
  | 'structure'
  | 'tenants'
  | 'stays'
  | 'agreements'
  | 'payments'
  | 'deposits'
  | 'staff'
  | 'settings'
  | 'ownership';

export type PropertyInvalidationReason = 'confirmed' | 'reconciled';

export interface PropertyInvalidationPublishInput {
  propertyId: string;
  userId: string;
  source: PropertyInvalidationSource;
  domains: readonly PropertyInvalidationDomain[];
  reason: PropertyInvalidationReason;
  mutationKey?: string;
}

export interface PropertyInvalidationEvent {
  seq: number;
  propertyId: string;
  userId: string;
  source: PropertyInvalidationSource;
  domains: readonly PropertyInvalidationDomain[];
  reason: PropertyInvalidationReason;
  mutationKey?: string;
}

export interface PropertyInvalidationBus {
  publish(input: PropertyInvalidationPublishInput): number | null;
  getVersion(
    propertyId: string | null | undefined,
    domain: PropertyInvalidationDomain
  ): number;
  getDomainsVersion(
    propertyId: string | null | undefined,
    domains: readonly PropertyInvalidationDomain[]
  ): number;
  subscribe(listener: (event: PropertyInvalidationEvent) => void): () => void;
}

export interface CoalescedPropertyRefresh {
  trigger(contextKey: string): Promise<void>;
  reset(contextKey?: string): void;
}

export function createPropertyInvalidationBus(): PropertyInvalidationBus {
  let seq = 0;
  const listeners = new Set<(event: PropertyInvalidationEvent) => void>();
  const versionsByProperty = new Map<
    string,
    Partial<Record<PropertyInvalidationDomain, number>>
  >();

  function publish(input: PropertyInvalidationPublishInput): number | null {
    const propertyId = input.propertyId.trim();
    const userId = input.userId.trim();
    if (
      !propertyId ||
      !userId ||
      (input.reason !== 'confirmed' && input.reason !== 'reconciled') ||
      input.domains.length === 0
    ) {
      return null;
    }

    const uniqueDomains: PropertyInvalidationDomain[] = [];
    for (const domain of input.domains) {
      if (!uniqueDomains.includes(domain)) {
        uniqueDomains.push(domain);
      }
    }

    seq += 1;
    const currentSeq = seq;

    let domainMap = versionsByProperty.get(propertyId);
    if (!domainMap) {
      domainMap = {};
      versionsByProperty.set(propertyId, domainMap);
    }
    for (const domain of uniqueDomains) {
      domainMap[domain] = (domainMap[domain] ?? 0) + 1;
    }

    const event: PropertyInvalidationEvent = {
      seq: currentSeq,
      propertyId,
      userId,
      source: input.source,
      domains: uniqueDomains,
      reason: input.reason,
      mutationKey: input.mutationKey,
    };

    for (const listener of Array.from(listeners)) {
      try {
        listener(event);
      } catch {
        // Subscriber errors are isolated so one consumer never blocks others.
      }
    }

    return currentSeq;
  }

  function getVersion(
    propertyId: string | null | undefined,
    domain: PropertyInvalidationDomain
  ): number {
    const trimmed = propertyId?.trim();
    if (!trimmed) {
      return 0;
    }
    return versionsByProperty.get(trimmed)?.[domain] ?? 0;
  }

  function getDomainsVersion(
    propertyId: string | null | undefined,
    domains: readonly PropertyInvalidationDomain[]
  ): number {
    const trimmed = propertyId?.trim();
    if (!trimmed || domains.length === 0) {
      return 0;
    }
    const domainMap = versionsByProperty.get(trimmed);
    if (!domainMap) {
      return 0;
    }
    let total = 0;
    for (const domain of domains) {
      total += domainMap[domain] ?? 0;
    }
    return total;
  }

  function subscribe(
    listener: (event: PropertyInvalidationEvent) => void
  ): () => void {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }

  return {
    publish,
    getVersion,
    getDomainsVersion,
    subscribe,
  };
}

let sharedBus: PropertyInvalidationBus | null = null;

export function getSharedPropertyInvalidationBus(): PropertyInvalidationBus {
  if (!sharedBus) {
    sharedBus = createPropertyInvalidationBus();
  }
  return sharedBus;
}

export function createCoalescedPropertyRefresh(
  runRefresh: (contextKey: string) => Promise<void> | void
): CoalescedPropertyRefresh {
  const entries = new Map<
    string,
    { promise: Promise<void>; pending: boolean; cancelled: boolean }
  >();

  function trigger(contextKey: string): Promise<void> {
    const existing = entries.get(contextKey);
    if (existing && !existing.cancelled) {
      existing.pending = true;
      return existing.promise;
    }

    const entry = {
      promise: Promise.resolve(),
      pending: false,
      cancelled: false,
    };

    const runLoop = async (): Promise<void> => {
      try {
        await runRefresh(contextKey);
        while (entry.pending && !entry.cancelled) {
          entry.pending = false;
          await runRefresh(contextKey);
        }
      } finally {
        if (entries.get(contextKey) === entry) {
          entries.delete(contextKey);
        }
      }
    };

    entry.promise = runLoop();
    entries.set(contextKey, entry);
    return entry.promise;
  }

  function reset(contextKey?: string): void {
    if (contextKey !== undefined) {
      const existing = entries.get(contextKey);
      if (existing) {
        existing.cancelled = true;
        entries.delete(contextKey);
      }
      return;
    }
    for (const entry of entries.values()) {
      entry.cancelled = true;
    }
    entries.clear();
  }

  return { trigger, reset };
}

export function attachPropertyInvalidationSubscriber(params: {
  bus: PropertyInvalidationBus;
  userId: string | null;
  propertyId: string | null;
  targetDomains: readonly PropertyInvalidationDomain[];
  ignoreSources?: readonly PropertyInvalidationSource[];
  onInvalidate: (event: PropertyInvalidationEvent) => Promise<void> | void;
}): () => void {
  const trimmedUserId = params.userId?.trim() ?? '';
  const trimmedPropertyId = params.propertyId?.trim() ?? '';
  if (!trimmedUserId || !trimmedPropertyId || params.targetDomains.length === 0) {
    return () => {};
  }

  const domainSet = new Set(params.targetDomains);
  const ignoredSourceSet = new Set(params.ignoreSources ?? []);
  const contextKey = `${trimmedUserId}:${trimmedPropertyId}`;
  let latestEvent: PropertyInvalidationEvent | null = null;
  let disposed = false;

  const coalesced = createCoalescedPropertyRefresh(async () => {
    if (disposed || !latestEvent) {
      return;
    }
    await params.onInvalidate(latestEvent);
  });

  const unsubscribe = params.bus.subscribe((event) => {
    if (disposed) {
      return;
    }
    if (
      event.propertyId !== trimmedPropertyId ||
      event.userId !== trimmedUserId
    ) {
      return;
    }
    if (ignoredSourceSet.has(event.source)) {
      return;
    }
    if (!event.domains.some((domain) => domainSet.has(domain))) {
      return;
    }
    latestEvent = event;
    void coalesced.trigger(contextKey);
  });

  return () => {
    disposed = true;
    coalesced.reset(contextKey);
    unsubscribe();
  };
}
