import {
  type ReactNode,
  createContext,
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
  type AgreementAccessSyncInput,
  type AgreementController,
  type AgreementControllerSnapshot,
  type CreateAgreementMutationResult,
  type EndAgreementMutationResult,
  type GeneratePeriodsMutationResult,
  createAgreementController,
} from './agreement-controller';
import type {
  AddAgreementTermInput,
  AgreementActionResult,
  AgreementBundle,
  AgreementClientResolverResult,
  CreateAgreementInput,
  DatabaseSchedulePreviewRow,
  EndAgreementInput,
  GenerateBillingPeriodsInput,
  PropertyBillingHubState,
  UpdateDraftAgreementInput,
  UpdateDraftTermInput,
} from './types';

export interface AgreementContextValue extends AgreementControllerSnapshot {
  loadTenantAgreements: (
    tenantId: string
  ) => Promise<AgreementActionResult<AgreementBundle[]>>;
  refreshTenantAgreements: () => Promise<
    AgreementActionResult<AgreementBundle[]>
  >;
  clearTenantAgreements: () => void;
  loadPropertyHub: () => Promise<
    AgreementActionResult<PropertyBillingHubState>
  >;
  refreshPropertyHub: () => Promise<
    AgreementActionResult<PropertyBillingHubState>
  >;
  previewDatabaseSchedule: (
    agreementId: string,
    throughDateExclusive: string
  ) => Promise<AgreementActionResult<DatabaseSchedulePreviewRow[]>>;
  previewLocalSchedule: (
    bundle: AgreementBundle,
    throughDateExclusive: string,
    stayCheckOutDate?: string | null
  ) => AgreementActionResult<DatabaseSchedulePreviewRow[]>;
  createAgreement: (
    input: CreateAgreementInput
  ) => Promise<AgreementActionResult<CreateAgreementMutationResult>>;
  updateDraftAgreement: (
    input: UpdateDraftAgreementInput
  ) => Promise<AgreementActionResult<AgreementBundle>>;
  activateDraftAgreement: (
    agreementId: string
  ) => Promise<AgreementActionResult<AgreementBundle>>;
  cancelDraftAgreement: (
    agreementId: string
  ) => Promise<AgreementActionResult<AgreementBundle>>;
  endAgreement: (
    input: EndAgreementInput
  ) => Promise<AgreementActionResult<EndAgreementMutationResult>>;
  addAgreementTerm: (
    input: AddAgreementTermInput
  ) => Promise<AgreementActionResult<AgreementBundle>>;
  updateDraftTerm: (
    input: UpdateDraftTermInput
  ) => Promise<AgreementActionResult<AgreementBundle>>;
  generateBillingPeriods: (
    input: GenerateBillingPeriodsInput
  ) => Promise<AgreementActionResult<GeneratePeriodsMutationResult>>;
  clearActionError: () => void;
  agreementsChangeVersion: number;
}

export const AgreementContext = createContext<AgreementContextValue | null>(
  null
);

export interface AgreementProviderBaseProps {
  children?: ReactNode;
  access: AgreementAccessSyncInput;
  resolveClient: () => AgreementClientResolverResult;
  onAgreementsChanged?: () => Promise<void>;
  invalidationBus?: PropertyInvalidationBus;
  getTodayIst?: () => string;
}

const INITIAL_SNAPSHOT: AgreementControllerSnapshot = {
  mutation: {
    propertyId: null,
    isMutating: false,
    isReconciling: false,
    activeMutationKey: null,
    actionError: null,
    lastOutcome: null,
  },
  tenantAgreements: {
    tenantId: null,
    loadStatus: 'idle',
    isRefreshing: false,
    loadError: null,
    bundles: [],
  },
  hub: {
    propertyId: null,
    loadStatus: 'idle',
    isRefreshing: false,
    loadError: null,
    agreements: [],
    activeStaysWithoutAgreement: [],
    totalCalculatedPaise: 0,
    activeAgreementCount: 0,
    draftAgreementCount: 0,
    endedAgreementCount: 0,
    hasMoreAgreements: false,
  },
};

const NOT_READY_ERROR = {
  ok: false as const,
  error: 'Rent agreement manager is still initializing.',
  category: 'unknown' as const,
  outcome: 'failed' as const,
};

export function AgreementProviderBase({
  children,
  access,
  resolveClient,
  onAgreementsChanged,
  invalidationBus,
  getTodayIst,
}: AgreementProviderBaseProps) {
  const controllerRef = useRef<AgreementController | null>(null);
  const onAgreementsChangedRef = useRef(onAgreementsChanged);

  useEffect(() => {
    onAgreementsChangedRef.current = onAgreementsChanged;
  }, [onAgreementsChanged]);

  const [snapshot, setSnapshot] =
    useState<AgreementControllerSnapshot>(INITIAL_SNAPSHOT);
  const [agreementsChangeVersion, setAgreementsChangeVersion] = useState(0);

  useEffect(() => {
    const controller = createAgreementController({
      resolveClient,
      onAgreementsChanged: async () => {
        setAgreementsChangeVersion((prev) => prev + 1);
        if (onAgreementsChangedRef.current) {
          await onAgreementsChangedRef.current();
        }
      },
      invalidationBus,
      getTodayIst,
    });
    controllerRef.current = controller;

    const unsubscribe = controller.subscribe((next) => {
      setSnapshot(next);
    });

    return () => {
      unsubscribe();
      controller.dispose();
      if (controllerRef.current === controller) {
        controllerRef.current = null;
      }
    };
  }, [resolveClient, invalidationBus, getTodayIst]);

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
    invalidationBus,
  ]);

  useEffect(() => {
    if (!invalidationBus || access.isAccessResolving) {
      return;
    }
    return attachPropertyInvalidationSubscriber({
      bus: invalidationBus,
      userId: access.userId,
      propertyId: access.activePropertyId,
      targetDomains: ['agreements'],
      ignoreSources: ['agreements'],
      onInvalidate: async () => {
        await controllerRef.current?.refreshLoadedAgreementViews();
      },
    });
  }, [
    invalidationBus,
    access.userId,
    access.activePropertyId,
    access.isAccessResolving,
  ]);

  const loadTenantAgreements = useCallback(async (tenantId: string) => {
    if (!controllerRef.current) return NOT_READY_ERROR;
    return controllerRef.current.loadTenantAgreements(tenantId);
  }, []);

  const refreshTenantAgreements = useCallback(async () => {
    if (!controllerRef.current) return NOT_READY_ERROR;
    return controllerRef.current.refreshTenantAgreements();
  }, []);

  const clearTenantAgreements = useCallback(() => {
    controllerRef.current?.clearTenantAgreements();
  }, []);

  const loadPropertyHub = useCallback(async () => {
    if (!controllerRef.current) return NOT_READY_ERROR;
    return controllerRef.current.loadPropertyHub();
  }, []);

  const refreshPropertyHub = useCallback(async () => {
    if (!controllerRef.current) return NOT_READY_ERROR;
    return controllerRef.current.refreshPropertyHub();
  }, []);

  const previewDatabaseSchedule = useCallback(
    async (agreementId: string, throughDateExclusive: string) => {
      if (!controllerRef.current) return NOT_READY_ERROR;
      return controllerRef.current.previewDatabaseSchedule(
        agreementId,
        throughDateExclusive
      );
    },
    []
  );

  const previewLocalSchedule = useCallback(
    (
      bundle: AgreementBundle,
      throughDateExclusive: string,
      stayCheckOutDate?: string | null
    ) => {
      if (!controllerRef.current) return NOT_READY_ERROR;
      return controllerRef.current.previewLocalSchedule(
        bundle,
        throughDateExclusive,
        stayCheckOutDate
      );
    },
    []
  );

  const createAgreement = useCallback(async (input: CreateAgreementInput) => {
    if (!controllerRef.current) return NOT_READY_ERROR;
    return controllerRef.current.createAgreement(input);
  }, []);

  const updateDraftAgreement = useCallback(
    async (input: UpdateDraftAgreementInput) => {
      if (!controllerRef.current) return NOT_READY_ERROR;
      return controllerRef.current.updateDraftAgreement(input);
    },
    []
  );

  const activateDraftAgreement = useCallback(async (agreementId: string) => {
    if (!controllerRef.current) return NOT_READY_ERROR;
    return controllerRef.current.activateDraftAgreement(agreementId);
  }, []);

  const cancelDraftAgreement = useCallback(async (agreementId: string) => {
    if (!controllerRef.current) return NOT_READY_ERROR;
    return controllerRef.current.cancelDraftAgreement(agreementId);
  }, []);

  const endAgreement = useCallback(async (input: EndAgreementInput) => {
    if (!controllerRef.current) return NOT_READY_ERROR;
    return controllerRef.current.endAgreement(input);
  }, []);

  const addAgreementTerm = useCallback(async (input: AddAgreementTermInput) => {
    if (!controllerRef.current) return NOT_READY_ERROR;
    return controllerRef.current.addAgreementTerm(input);
  }, []);

  const updateDraftTerm = useCallback(async (input: UpdateDraftTermInput) => {
    if (!controllerRef.current) return NOT_READY_ERROR;
    return controllerRef.current.updateDraftTerm(input);
  }, []);

  const generateBillingPeriods = useCallback(
    async (input: GenerateBillingPeriodsInput) => {
      if (!controllerRef.current) return NOT_READY_ERROR;
      return controllerRef.current.generateBillingPeriods(input);
    },
    []
  );

  const clearActionError = useCallback(() => {
    controllerRef.current?.clearActionError();
  }, []);

  const value = useMemo<AgreementContextValue>(
    () => ({
      ...snapshot,
      loadTenantAgreements,
      refreshTenantAgreements,
      clearTenantAgreements,
      loadPropertyHub,
      refreshPropertyHub,
      previewDatabaseSchedule,
      previewLocalSchedule,
      createAgreement,
      updateDraftAgreement,
      activateDraftAgreement,
      cancelDraftAgreement,
      endAgreement,
      addAgreementTerm,
      updateDraftTerm,
      generateBillingPeriods,
      clearActionError,
      agreementsChangeVersion,
    }),
    [
      snapshot,
      loadTenantAgreements,
      refreshTenantAgreements,
      clearTenantAgreements,
      loadPropertyHub,
      refreshPropertyHub,
      previewDatabaseSchedule,
      previewLocalSchedule,
      createAgreement,
      updateDraftAgreement,
      activateDraftAgreement,
      cancelDraftAgreement,
      endAgreement,
      addAgreementTerm,
      updateDraftTerm,
      generateBillingPeriods,
      clearActionError,
      agreementsChangeVersion,
    ]
  );

  return (
    <AgreementContext.Provider value={value}>
      {children}
    </AgreementContext.Provider>
  );
}

export function useAgreements(): AgreementContextValue {
  const ctx = useContext(AgreementContext);
  if (!ctx) {
    throw new Error('useAgreements must be used within an AgreementProvider.');
  }
  return ctx;
}
