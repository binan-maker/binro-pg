import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';

import { MOCK_FINANCIAL_RECORDS, MOCK_PROPERTIES } from '@/data/mock-home-data';
import {
  ALL_PROPERTIES_ID,
  type AddMockDueInput,
  type FinanceSection,
  type FinanceTab,
  type MockFinancialRecord,
  type MockProperty,
} from '@/types/home';
import { determineDuePeriod } from '@/utils/finance';

type PropertyContextValue = {
  properties: readonly MockProperty[];
  selectedPropertyId: string;
  selectedProperty: MockProperty | null;
  selectedPropertyLabel: string;
  selectProperty: (propertyId: string) => void;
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
  initialProperties = MOCK_PROPERTIES,
  initialFinancialRecords = MOCK_FINANCIAL_RECORDS,
}: {
  children: ReactNode;
  initialProperties?: readonly MockProperty[];
  initialFinancialRecords?: readonly MockFinancialRecord[];
}) {
  const [selectedPropertyId, setSelectedPropertyId] = useState<string>(ALL_PROPERTIES_ID);
  const [activeFinanceTab, setActiveFinanceTabState] = useState<FinanceTab>('due');
  const [financialRecords, setFinancialRecords] = useState<readonly MockFinancialRecord[]>(
    initialFinancialRecords
  );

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
        initialProperties.some((p) => p.id === propertyId)
      ) {
        setSelectedPropertyId(propertyId);
      }
    },
    [initialProperties]
  );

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
        : (initialProperties.find((p) => p.id === selectedPropertyId) ?? null);

    let selectedPropertyLabel = 'All Properties';
    if (initialProperties.length === 0) {
      selectedPropertyLabel = 'No Properties';
    } else if (selectedProperty) {
      selectedPropertyLabel = selectedProperty.name;
    }

    return {
      properties: initialProperties,
      selectedPropertyId:
        selectedPropertyId === ALL_PROPERTIES_ID || selectedProperty
          ? selectedPropertyId
          : ALL_PROPERTIES_ID,
      selectedProperty,
      selectedPropertyLabel,
      selectProperty,
      financeSection,
      setFinanceSection,
      activeFinanceTab,
      setActiveFinanceTab,
      financialRecords,
      addMockDue,
    };
  }, [
    initialProperties,
    selectedPropertyId,
    selectProperty,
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
