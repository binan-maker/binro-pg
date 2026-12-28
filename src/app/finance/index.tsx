import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  AlertCircle,
  Banknote,
  Building2,
  CalendarCheck,
  CalendarClock,
  ChevronDown,
  ChevronsRight,
  Clock,
  CreditCard,
  FilePlus2,
  IndianRupee,
  Percent,
  Receipt,
  RotateCcw,
  TrendingDown,
  TrendingUp,
  Wallet,
} from 'lucide-react-native';
import { useEffect, useMemo, useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { FinanceSearchBar } from '@/components/finance/finance-search-bar';
import {
  FinanceSummaryGrid,
  type FinanceSummaryCardItem,
} from '@/components/finance/finance-summary-grid';
import { FinanceTabs } from '@/components/finance/finance-tabs';
import { PendingDuesList } from '@/components/finance/pending-dues-list';
import {
  ActionNoticeModal,
  type ActionNotice,
} from '@/components/home/action-notice-modal';
import {
  HomeErrorState,
  HomeLoadingState,
} from '@/components/home/home-state-views';
import { PropertySelectionSheet } from '@/components/home/property-selection-sheet';
import { Colors, MaxContentWidth, Spacing } from '@/constants/theme';
import { usePropertySelection } from '@/context/property-context';
import { MOCK_HOME_DATASET } from '@/data/mock-home-data';
import type { FinanceTab, PendingDueTenantItem } from '@/types/home';
import {
  buildPendingDueTenants,
  computeFinanceMetrics,
  filterPendingDueTenants,
  formatINR,
} from '@/utils/finance';

function parseSectionParam(value: string | string[] | undefined): FinanceTab | null {
  if (value === 'due' || value === 'collection' || value === 'expenses' || value === 'refunds') {
    return value;
  }
  return null;
}

export default function FinanceScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ section?: string }>();
  const {
    properties,
    selectedPropertyId,
    selectedPropertyLabel,
    selectProperty,
    activeFinanceTab,
    setActiveFinanceTab,
    financialRecords,
  } = usePropertySelection();

  const [propertySheetVisible, setPropertySheetVisible] = useState(false);
  const [duesSearchQuery, setDuesSearchQuery] = useState('');
  const [notice, setNotice] = useState<ActionNotice | null>(null);
  const [isLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    const paramTab = parseSectionParam(params.section);
    if (paramTab) {
      setActiveFinanceTab(paramTab);
    }
  }, [params.section, setActiveFinanceTab]);

  const handleChangeTab = (tab: FinanceTab) => {
    setActiveFinanceTab(tab);
    router.setParams({ section: tab });
  };

  const activeDataset = useMemo(() => {
    const propertyIds = new Set(properties.map((p) => p.id));
    return {
      properties,
      rooms: MOCK_HOME_DATASET.rooms.filter((r) => propertyIds.has(r.propertyId)),
      tenants: MOCK_HOME_DATASET.tenants.filter((t) => propertyIds.has(t.propertyId)),
      staff: MOCK_HOME_DATASET.staff.filter((s) => propertyIds.has(s.propertyId)),
      financialRecords: financialRecords.filter((f) => propertyIds.has(f.propertyId)),
    };
  }, [properties, financialRecords]);

  const metrics = useMemo(
    () => computeFinanceMetrics(activeDataset.financialRecords, selectedPropertyId),
    [activeDataset.financialRecords, selectedPropertyId]
  );

  const pendingDues = useMemo(
    () => buildPendingDueTenants(activeDataset, selectedPropertyId),
    [activeDataset, selectedPropertyId]
  );

  const filteredPendingDues = useMemo(
    () => filterPendingDueTenants(pendingDues, duesSearchQuery),
    [pendingDues, duesSearchQuery]
  );

  const duesSummaryItems: readonly FinanceSummaryCardItem[] = [
    {
      id: 'total-due',
      label: 'Total Due',
      value: formatINR(metrics.totalDue),
      icon: AlertCircle,
      tone: 'due',
    },
    {
      id: 'this-month-due',
      label: 'This Month Due',
      value: formatINR(metrics.thisMonthDue),
      icon: CalendarClock,
      tone: 'due',
    },
    {
      id: 'previous-month-due',
      label: 'Previous Month Due',
      value: formatINR(metrics.previousMonthDue),
      icon: Clock,
      tone: 'due',
    },
    {
      id: 'on-time-payment',
      label: 'On-Time Payment (%)',
      value: 'N/A',
      icon: Percent,
      tone: 'neutral',
      helper: 'Requires payment due-date logs',
    },
  ];

  const collectionSummaryItems: readonly FinanceSummaryCardItem[] = [
    {
      id: 'today-collection',
      label: "Today's Collection",
      value: formatINR(metrics.todayCollection),
      icon: Banknote,
      tone: 'primary',
    },
    {
      id: 'this-month-collection',
      label: 'This Month Collection',
      value: formatINR(metrics.thisMonthCollection),
      icon: CalendarCheck,
      tone: 'primary',
    },
    {
      id: 'previous-month-collection',
      label: 'Previous Month Collection',
      value: formatINR(metrics.previousMonthCollection),
      icon: Wallet,
      tone: 'primary',
    },
    {
      id: 'total-collection',
      label: 'Total Collection',
      value: formatINR(metrics.totalCollection),
      icon: IndianRupee,
      tone: 'primary',
    },
  ];

  const expensesSummaryItems: readonly FinanceSummaryCardItem[] = [
    {
      id: 'this-month-expenses',
      label: 'This Month Expenses',
      value: formatINR(metrics.thisMonthExpenses),
      icon: Receipt,
      tone: 'expense',
    },
    {
      id: 'previous-month-expenses',
      label: 'Previous Month Expenses',
      value: formatINR(metrics.previousMonthExpenses),
      icon: TrendingDown,
      tone: 'expense',
    },
    {
      id: 'total-expenses',
      label: 'Total Expenses',
      value: formatINR(metrics.totalExpenses),
      icon: TrendingUp,
      tone: 'expense',
    },
  ];

  const handlePressPendingTenant = (item: PendingDueTenantItem) => {
    setNotice({
      title: item.tenantName,
      message: `Room ${item.roomNumber} · ${item.bedLabel} · ${item.propertyName}\nOutstanding mock due: ${formatINR(item.totalAmount)}`,
      note: 'The Tenant Details / Due Details screen route has not been created yet.',
    });
  };

  const handleAddNewProperty = () => {
    setNotice({
      title: 'Add New Property',
      message:
        'The Add Property screen route has not been created yet. It will be connected once property creation routes are built.',
    });
  };

  const hasProperties = properties.length > 0;

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={styles.safeArea}>
      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}>
        <View style={styles.topBand}>
          <View style={styles.topBandInner}>
            <View style={styles.topHeader}>
              <View>
                <Text style={styles.brand}>BinRo PG</Text>
                <Text style={styles.title}>Finance</Text>
              </View>

              <Pressable
                onPress={() => setPropertySheetVisible(true)}
                accessibilityRole="button"
                accessibilityLabel={`Property: ${selectedPropertyLabel}. Tap to change property.`}
                style={({ pressed }) => [styles.propertyPill, pressed && styles.pressed]}>
                <Building2 size={15} color={Colors.light.primary} strokeWidth={2} />
                <Text style={styles.propertyPillText} numberOfLines={1}>
                  {selectedPropertyLabel}
                </Text>
                <ChevronDown size={15} color={Colors.light.textSecondary} strokeWidth={2.2} />
              </Pressable>
            </View>

            <FinanceTabs activeTab={activeFinanceTab} onChangeTab={handleChangeTab} />
          </View>
        </View>

        <View style={styles.bodyInner}>
          {isLoading ? (
            <HomeLoadingState />
          ) : errorMessage ? (
            <HomeErrorState
              message={errorMessage}
              onRetry={() => setErrorMessage(null)}
            />
          ) : !hasProperties ? (
            <View style={styles.emptyCard}>
              <View style={styles.emptyIconWrap}>
                <Building2 size={24} color={Colors.light.primary} strokeWidth={1.9} />
              </View>
              <Text style={styles.emptyTitle}>No properties added yet</Text>
              <Text style={styles.emptyMessage}>
                Add a property first to view dues, collections, expenses, and refunds.
              </Text>
            </View>
          ) : activeFinanceTab === 'due' ? (
            <View style={styles.tabBody}>
              <FinanceSearchBar
                value={duesSearchQuery}
                onChangeText={setDuesSearchQuery}
                placeholder="Search tenant, room, or due category..."
                accessibilityLabel="Search tenants and due records"
              />

              <FinanceSummaryGrid items={duesSummaryItems} />

              <Pressable
                onPress={() => router.push('/finance/add-due')}
                accessibilityRole="button"
                accessibilityLabel="Add New Due"
                style={({ pressed }) => [styles.actionCard, pressed && styles.pressed]}>
                <View style={[styles.actionIconWrap, { backgroundColor: Colors.light.dueMuted }]}>
                  <FilePlus2 size={20} color={Colors.light.due} strokeWidth={2} />
                </View>
                <Text style={styles.actionCardText}>Add New Due</Text>
                <ChevronsRight size={20} color={Colors.light.textSecondary} strokeWidth={2} />
              </Pressable>

              <PendingDuesList
                items={filteredPendingDues}
                hasSearchQuery={duesSearchQuery.trim().length > 0}
                onPressTenant={handlePressPendingTenant}
              />
            </View>
          ) : activeFinanceTab === 'collection' ? (
            <View style={styles.tabBody}>
              <FinanceSummaryGrid items={collectionSummaryItems} />

              <Pressable
                onPress={() => router.push('/finance/record-payment')}
                accessibilityRole="button"
                accessibilityLabel="Record Payment"
                style={({ pressed }) => [styles.actionCard, pressed && styles.pressed]}>
                <View
                  style={[styles.actionIconWrap, { backgroundColor: Colors.light.primaryMuted }]}>
                  <CreditCard size={20} color={Colors.light.primary} strokeWidth={2} />
                </View>
                <Text style={styles.actionCardText}>Record Payment</Text>
                <ChevronsRight size={20} color={Colors.light.textSecondary} strokeWidth={2} />
              </Pressable>
            </View>
          ) : activeFinanceTab === 'expenses' ? (
            <View style={styles.tabBody}>
              <FinanceSummaryGrid items={expensesSummaryItems} />

              <Pressable
                onPress={() => router.push('/finance/add-expense')}
                accessibilityRole="button"
                accessibilityLabel="Add New Expense"
                style={({ pressed }) => [styles.actionCard, pressed && styles.pressed]}>
                <View
                  style={[styles.actionIconWrap, { backgroundColor: Colors.light.expenseMuted }]}>
                  <Wallet size={20} color={Colors.light.expense} strokeWidth={2} />
                </View>
                <Text style={styles.actionCardText}>Add New Expense</Text>
                <ChevronsRight size={20} color={Colors.light.textSecondary} strokeWidth={2} />
              </Pressable>
            </View>
          ) : (
            <View style={styles.tabBody}>
              <View style={styles.refundsCard}>
                <View style={styles.refundsIconWrap}>
                  <RotateCcw size={24} color={Colors.light.primary} strokeWidth={1.9} />
                </View>
                <Text style={styles.refundsTitle}>Refunds — Specification Pending</Text>
                <Text style={styles.refundsMessage}>
                  Refund summary metrics, refund creation forms, and refund workflows have not yet been specified in PLAN.md. No placeholder figures or unapproved actions are shown here.
                </Text>
              </View>
            </View>
          )}

          <Text style={styles.mockFooterNote}>
            Mock data preview · Changes apply in memory for UI testing only.
          </Text>
        </View>
      </ScrollView>

      <PropertySelectionSheet
        visible={propertySheetVisible}
        properties={properties}
        selectedPropertyId={selectedPropertyId}
        onClose={() => setPropertySheetVisible(false)}
        onSelect={selectProperty}
        onAddNewProperty={handleAddNewProperty}
      />

      <ActionNoticeModal notice={notice} onClose={() => setNotice(null)} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: Colors.light.primaryMuted,
  },
  scrollView: {
    flex: 1,
    backgroundColor: Colors.light.background,
  },
  scrollContent: {
    paddingBottom: Spacing.five,
  },
  topBand: {
    width: '100%',
    backgroundColor: Colors.light.primaryMuted,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#D0E3E5',
    alignItems: 'center',
    paddingHorizontal: Spacing.three,
  },
  topBandInner: {
    width: '100%',
    maxWidth: MaxContentWidth,
    gap: 10,
  },
  topHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
    paddingTop: Spacing.two + 4,
  },
  brand: {
    fontSize: 11,
    fontWeight: '600',
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    color: Colors.light.primary,
  },
  title: {
    fontSize: 24,
    lineHeight: 30,
    fontWeight: '700',
    letterSpacing: -0.3,
    color: Colors.light.text,
  },
  propertyPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    maxWidth: '58%',
    minHeight: 38,
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: Colors.light.surface,
    borderWidth: 1,
    borderColor: '#C5DCDF',
  },
  propertyPillText: {
    flexShrink: 1,
    fontSize: 13,
    fontWeight: '600',
    color: Colors.light.text,
  },
  bodyInner: {
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.three,
    gap: Spacing.three,
  },
  tabBody: {
    gap: Spacing.three,
  },
  actionCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 56,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 16,
    backgroundColor: Colors.light.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: Colors.light.border,
  },
  actionIconWrap: {
    width: 38,
    height: 38,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionCardText: {
    flex: 1,
    fontSize: 15,
    fontWeight: '600',
    color: Colors.light.text,
  },
  emptyCard: {
    backgroundColor: Colors.light.surface,
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: Colors.light.border,
    paddingHorizontal: Spacing.four,
    paddingVertical: Spacing.five,
    alignItems: 'center',
    gap: Spacing.two,
  },
  emptyIconWrap: {
    width: 48,
    height: 48,
    borderRadius: 14,
    backgroundColor: Colors.light.primaryMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: Colors.light.text,
  },
  emptyMessage: {
    fontSize: 13,
    lineHeight: 19,
    color: Colors.light.textSecondary,
    textAlign: 'center',
  },
  refundsCard: {
    backgroundColor: Colors.light.surface,
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: Colors.light.border,
    paddingHorizontal: Spacing.four,
    paddingVertical: Spacing.five,
    alignItems: 'center',
    gap: Spacing.two + 2,
  },
  refundsIconWrap: {
    width: 52,
    height: 52,
    borderRadius: 16,
    backgroundColor: Colors.light.primaryMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  refundsTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: Colors.light.text,
    textAlign: 'center',
  },
  refundsMessage: {
    fontSize: 13,
    lineHeight: 20,
    color: Colors.light.textSecondary,
    textAlign: 'center',
  },
  mockFooterNote: {
    fontSize: 11,
    lineHeight: 16,
    color: Colors.light.textSecondary,
    textAlign: 'center',
    paddingTop: Spacing.one,
  },
  pressed: {
    opacity: 0.74,
  },
});
