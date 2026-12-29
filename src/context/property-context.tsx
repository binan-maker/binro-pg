import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';

import { DEMO_MODE_ENABLED } from '@/constants/app-mode';
import {
  MOCK_FINANCIAL_RECORDS,
  MOCK_PROPERTIES,
  MOCK_ROOMS,
  MOCK_STAFF,
  MOCK_TENANTS,
} from '@/data/mock-home-data';
import {
  MOCK_ACTIVE_TENANT_STATUSES,
  MOCK_MOVED_OUT_TENANTS,
} from '@/data/mock-tenants-data';
import { validatePropertyForm } from '@/lib/property-form';
import {
  ALL_PROPERTIES_ID,
  type AddMockDueInput,
  type AddPropertyInput,
  type FinanceSection,
  type FinanceTab,
  type MockFinancialRecord,
  type MockProperty,
  type MockRoom,
  type MockStaffMember,
  type MockTenant,
} from '@/types/home';
import type {
  ActiveTenantStatusAssignment,
  MovedOutTenantRecord,
} from '@/types/tenants';
import { determineDuePeriod } from '@/utils/finance';

const EMPTY_PROPERTIES: readonly MockProperty[] = [];
const EMPTY_ROOMS: readonly MockRoom[] = [];
const EMPTY_TENANTS: readonly MockTenant[] = [];
const EMPTY_STAFF: readonly MockStaffMember[] = [];
const EMPTY_FINANCIAL_RECORDS: readonly MockFinancialRecord[] = [];
const EMPTY_ACTIVE_TENANT_STATUSES: readonly ActiveTenantStatusAssignment[] = [];
const EMPTY_MOVED_OUT_TENANTS: readonly MovedOutTenantRecord[] = [];

type PropertyContextValue = {
  isDemoMode: boolean;
  properties: readonly MockProperty[];
  rooms: readonly MockRoom[];
  tenants: readonly MockTenant[];
  staff: readonly MockStaffMember[];
  activeTenantStatuses: readonly ActiveTenantStatusAssignment[];
  movedOutTenants: readonly MovedOutTenantRecord[];
  selectedPropertyId: string;
  selectedProperty: MockProperty | null;
  selectedPropertyLabel: string;
  selectProperty: (propertyId: string) => void;
  addProperty: (input: AddPropertyInput) => MockProperty;
  isAddPropertyModalOpen: boolean;
  openAddPropertyModal: () => void;
  closeAddPropertyModal: () => void;
  financeSection: FinanceSection;
  setFinanceSection: (section: FinanceSection) => void;
  activeFinanceTab: FinanceTab;
  setActiveFinanceTab: (tab: FinanceTab) => void;
  financialRecords: readonly MockFinancialRecord[];
  addMockDue: (input: AddMockDueInput) => MockFinancialRecord;
};

const PropertyContext = createContext<PropertyContextValue | null>(null);

export function PropertyProvider({
  children,
  demoMode = DEMO_MODE_ENABLED,
  initialProperties,
  initialFinancialRecords,
}: {
  children: ReactNode;
  demoMode?: boolean;
  initialProperties?: readonly MockProperty[];
  initialFinancialRecords?: readonly MockFinancialRecord[];
}) {
  const effectiveInitialProperties =
    initialProperties ?? (demoMode ? MOCK_PROPERTIES : EMPTY_PROPERTIES);
  const effectiveInitialFinancialRecords =
    initialFinancialRecords ?? (demoMode ? MOCK_FINANCIAL_RECORDS : EMPTY_FINANCIAL_RECORDS);
  const rooms = demoMode ? MOCK_ROOMS : EMPTY_ROOMS;
  const tenants = demoMode ? MOCK_TENANTS : EMPTY_TENANTS;
  const staff = demoMode ? MOCK_STAFF : EMPTY_STAFF;
  const activeTenantStatuses = demoMode
    ? MOCK_ACTIVE_TENANT_STATUSES
    : EMPTY_ACTIVE_TENANT_STATUSES;
  const movedOutTenants = demoMode ? MOCK_MOVED_OUT_TENANTS : EMPTY_MOVED_OUT_TENANTS;

  const propertyIdCounterRef = useRef(0);
  const [properties, setProperties] = useState<readonly MockProperty[]>(
    effectiveInitialProperties
  );
  const [selectedPropertyId, setSelectedPropertyId] = useState<string>(ALL_PROPERTIES_ID);
  const [isAddPropertyModalOpen, setIsAddPropertyModalOpen] = useState(false);
  const [activeFinanceTab, setActiveFinanceTabState] = useState<FinanceTab>('due');
  const [financialRecords, setFinancialRecords] = useState<readonly MockFinancialRecord[]>(
    effectiveInitialFinancialRecords
  );

  const openAddPropertyModal = useCallback(() => {
    setIsAddPropertyModalOpen(true);
  }, []);

  const closeAddPropertyModal = useCallback(() => {
    setIsAddPropertyModalOpen(false);
  }, []);

  const setActiveFinanceTab = useCallback((tab: FinanceTab) => {
    setActiveFinanceTabState(tab);
  }, []);

  const setFinanceSection = useCallback((section: FinanceSection) => {
    setActiveFinanceTabState(section);
  }, []);

  const selectProperty = useCallback(
    (propertyId: string) => {
      if (
        propertyId === ALL_PROPERTIES_ID ||
        properties.some((p) => p.id === propertyId)
      ) {
        setSelectedPropertyId(propertyId);
      }
    },
    [properties]
  );

  const addProperty = useCallback((input: AddPropertyInput): MockProperty => {
    const validation = validatePropertyForm(input);
    if (!validation.valid) {
      const firstError = validation.errors[validation.firstInvalidField] ?? 'Invalid property details.';
      throw new Error(firstError);
    }

    propertyIdCounterRef.current += 1;
    const newProperty: MockProperty = {
      id: `prop-${Date.now()}-${propertyIdCounterRef.current}`,
      name: validation.value.name,
      pincode: validation.value.pincode,
    };

    if (validation.value.ownerName) {
      newProperty.ownerName = validation.value.ownerName;
    }
    if (validation.value.ownerPhone) {
      newProperty.ownerPhone = validation.value.ownerPhone;
    }
    if (validation.value.type) {
      newProperty.type = validation.value.type;
    }

    setProperties((prev) => [...prev, newProperty]);
    setSelectedPropertyId(newProperty.id);
    setIsAddPropertyModalOpen(false);
    return newProperty;
  }, []);

  const addMockDue = useCallback((input: AddMockDueInput): MockFinancialRecord => {
    const newRecord: MockFinancialRecord = {
      id: `mock-fin-due-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      propertyId: input.propertyId,
      tenantId: input.tenantId,
      type: 'due',
      period: determineDuePeriod(input.dueFrom),
      amount: Math.round(input.amount),
      category: input.category,
      dueFrom: input.dueFrom,
      dueTo: input.dueTo,
      description: input.description?.trim() || `${input.category} due (mock)`,
    };
    setFinancialRecords((prev) => [newRecord, ...prev]);
    return newRecord;
  }, []);

  const financeSection: FinanceSection =
    activeFinanceTab === 'refunds' ? 'due' : activeFinanceTab;

  const value = useMemo<PropertyContextValue>(() => {
    const selectedProperty =
      selectedPropertyId === ALL_PROPERTIES_ID
        ? null
        : (properties.find((p) => p.id === selectedPropertyId) ?? null);

    let selectedPropertyLabel = 'All Properties';
    if (properties.length === 0) {
      selectedPropertyLabel = 'No Properties';
    } else if (selectedProperty) {
      selectedPropertyLabel = selectedProperty.name;
    }

    return {
      isDemoMode: demoMode,
      properties,
      rooms,
      tenants,
      staff,
      activeTenantStatuses,
      movedOutTenants,
      selectedPropertyId:
        selectedPropertyId === ALL_PROPERTIES_ID || selectedProperty
          ? selectedPropertyId
          : ALL_PROPERTIES_ID,
      selectedProperty,
      selectedPropertyLabel,
      selectProperty,
      addProperty,
      isAddPropertyModalOpen,
      openAddPropertyModal,
      closeAddPropertyModal,
      financeSection,
      setFinanceSection,
      activeFinanceTab,
      setActiveFinanceTab,
      financialRecords,
      addMockDue,
    };
  }, [
    demoMode,
    properties,
    rooms,
    tenants,
    staff,
    activeTenantStatuses,
    movedOutTenants,
    selectedPropertyId,
    selectProperty,
    addProperty,
    isAddPropertyModalOpen,
    openAddPropertyModal,
    closeAddPropertyModal,
    financeSection,
    setFinanceSection,
    activeFinanceTab,
    setActiveFinanceTab,
    financialRecords,
    addMockDue,
  ]);

  return <PropertyContext.Provider value={value}>{children}</PropertyContext.Provider>;
}

export function usePropertySelection() {
  const context = useContext(PropertyContext);
  if (!context) {
    throw new Error('usePropertySelection must be used within a PropertyProvider');
  }
  return context;
}
