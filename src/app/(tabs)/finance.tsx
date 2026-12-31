import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  Building2,
  ChevronDown,
  ChevronsRight,
  CreditCard,
  IndianRupee,
} from 'lucide-react-native';
import { useEffect, useMemo, useState } from 'react';
import {
  Linking,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { FinanceFilterSheet } from '@/components/finance/finance-filter-sheet';
import {
  CollectedPaymentsList,
  RefundsList,
} from '@/components/finance/finance-records-lists';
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
  COLLECTION_MONEY_GREEN,
  CollectionNotesRupeeIcon,
  DueCalendarRupeeIcon,
  REFUND_TEAL_GREEN,
  RefundRupeeIcon,
  THIS_MONTH_DUE_ICON_COLOR,
} from '@/components/home/finance-overview';
import {
  HomeErrorState,
  HomeLoadingState,
} from '@/components/home/home-state-views';
import { PropertySelectionSheet } from '@/components/home/property-selection-sheet';
import {
  BrandedBodyFade,
  BrandedTopSafeAreaTint,
} from '@/components/ui/branded-screen-background';
import {
  STICKY_HEADER_TOP_COLOR,
  StickyHeaderBottomFade,
  StickyHeaderSurface,
} from '@/components/ui/sticky-header-surface';
import { BrandedBackground, Colors, MaxContentWidth, Spacing, Typography } from '@/constants/theme';
import { usePropertySelection } from '@/context/property-context';
import type { FinanceTab, PendingDueTenantItem } from '@/types/home';
import {
  buildCollectionRecordsList,
  buildRefundRecordsList,
  computeFinanceMetrics,
  computeOnTimePaymentPercent,
  computeRefundMetrics,
  countActiveFinanceFilters,
  createDefaultFinanceFilters,
  filterAndSortPendingDueTenants,
  formatINR,
  formatShortDate,
  type FinanceCollectionListItem,
  type FinanceFilterState,
  type FinanceRefundListItem,
} from '@/utils/finance';
import {
  buildWhatsAppDueSummaryReminderUrl,
  buildWhatsAppPaymentReceiptUrl,
} from '@/utils/tenant-details';

type VisibleFinanceTab = 'due' | 'collection' | 'refunds';

function parseSectionParam(value: string | string[] | undefined): VisibleFinanceTab | null {
  if (value === 'due' || value === 'collection' || value === 'refunds') {
    return value;
  }
  if (value === 'expenses') {
    return 'due';
  }
  return null;
}

export default function FinanceScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ section?: string }>();
  const {
    isDemoMode,
    properties,
    rooms,
    tenants,
    movedOutTenants,
    staff,
    selectedPropertyId,
    selectedPropertyLabel,
    selectProperty,
    openAddPropertyModal,
    activeFinanceTab,
    setActiveFinanceTab,
    financialRecords,
  } = usePropertySelection();

  const [propertySheetVisible, setPropertySheetVisible] = useState(false);
  const [filterSheetVisible, setFilterSheetVisible] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [duesFilters, setDuesFilters] = useState<FinanceFilterState>(() =>
    createDefaultFinanceFilters()
  );
  const [collectionFilters, setCollectionFilters] = useState<FinanceFilterState>(() =>
    createDefaultFinanceFilters()
  );
  const [refundsFilters, setRefundsFilters] = useState<FinanceFilterState>(() =>
    createDefaultFinanceFilters()
  );
  const [notice, setNotice] = useState<ActionNotice | null>(null);
  const [isLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isScrolled, setIsScrolled] = useState(false);

  const effectiveTab: VisibleFinanceTab =
    activeFinanceTab === 'collection' || activeFinanceTab === 'refunds'
      ? activeFinanceTab
      : 'due';

  const handleScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const next = event.nativeEvent.contentOffset.y > 4;
    setIsScrolled((prev) => (prev === next ? prev : next));
  };

  useEffect(() => {
    const paramTab = parseSectionParam(params.section);
    if (paramTab) {
      setActiveFinanceTab(paramTab);
    } else if (activeFinanceTab === 'expenses') {
      setActiveFinanceTab('due');
    }
  }, [params.section, activeFinanceTab, setActiveFinanceTab]);

  const handleChangeTab = (tab: FinanceTab) => {
    if (tab === 'due' || tab === 'collection' || tab === 'refunds') {
      setActiveFinanceTab(tab);
    }
  };

  const activeDataset = useMemo(() => {
    const propertyIds = new Set(properties.map((p) => p.id));
    return {
      properties,
      rooms: rooms.filter((r) => propertyIds.has(r.propertyId)),
      tenants: tenants.filter((t) => propertyIds.has(t.propertyId)),
      movedOutTenants: movedOutTenants.filter(
        (t) =>
          propertyIds.has(t.propertyId) ||
          (t.previousPropertyIds?.some((prevId) => propertyIds.has(prevId)) ?? false)
      ),
      staff: staff.filter((s) => propertyIds.has(s.propertyId)),
      financialRecords: financialRecords.filter((f) => propertyIds.has(f.propertyId)),
    };
  }, [properties, rooms, tenants, movedOutTenants, staff, financialRecords]);

  const metrics = useMemo(
    () => computeFinanceMetrics(activeDataset.financialRecords, selectedPropertyId),
    [activeDataset.financialRecords, selectedPropertyId]
  );

  const refundMetrics = useMemo(
    () => computeRefundMetrics(activeDataset.financialRecords, selectedPropertyId),
    [activeDataset.financialRecords, selectedPropertyId]
  );

  const onTimeStats = useMemo(
    () => computeOnTimePaymentPercent(activeDataset, selectedPropertyId),
    [activeDataset, selectedPropertyId]
  );

  const filteredPendingDues = useMemo(
    () =>
      filterAndSortPendingDueTenants(
        activeDataset,
        selectedPropertyId,
        searchQuery,
        duesFilters
      ),
    [activeDataset, selectedPropertyId, searchQuery, duesFilters]
  );

  const filteredCollections = useMemo(
    () =>
      buildCollectionRecordsList(
        activeDataset,
        selectedPropertyId,
        collectionFilters,
        searchQuery
      ),
    [activeDataset, selectedPropertyId, collectionFilters, searchQuery]
  );

  const filteredRefunds = useMemo(
    () =>
      buildRefundRecordsList(
        activeDataset,
        selectedPropertyId,
        refundsFilters,
        searchQuery
      ),
    [activeDataset, selectedPropertyId, refundsFilters, searchQuery]
  );

  const duesSummaryItems: readonly FinanceSummaryCardItem[] = useMemo(
    () => [
      {
        id: 'total-due',
        label: 'Total Due',
        labelLine1: 'Total',
        labelLine2: 'Due',
        value: formatINR(metrics.totalDue),
        valueColor: Colors.light.primaryAccent,
        renderIcon: () => <DueCalendarRupeeIcon color={THIS_MONTH_DUE_ICON_COLOR} />,
      },
      {
        id: 'this-month-due',
        label: 'This Month Due',
        labelLine1: 'This Month',
        labelLine2: 'Due',
        value: formatINR(metrics.thisMonthDue),
        valueColor: Colors.light.primaryAccent,
        renderIcon: () => <DueCalendarRupeeIcon color={THIS_MONTH_DUE_ICON_COLOR} />,
      },
      {
        id: 'previous-month-due',
        label: 'Previous Month Due',
        labelLine1: 'Prev Month',
        labelLine2: 'Due',
        value: formatINR(metrics.previousMonthDue),
        valueColor: Colors.light.primaryAccent,
        renderIcon: () => <DueCalendarRupeeIcon color={THIS_MONTH_DUE_ICON_COLOR} />,
      },
      {
        id: 'on-time-payment',
        label: 'On-Time Payment (%)',
        labelLine1: 'On Time',
        labelLine2: 'Payment (%)',
        value: onTimeStats.percent !== null ? `${onTimeStats.percent} %` : '—',
        valueColor: Colors.light.primaryAccent,
        renderIcon: () => <DueCalendarRupeeIcon color={THIS_MONTH_DUE_ICON_COLOR} />,
      },
    ],
    [metrics, onTimeStats]
  );

  const collectionSummaryItems: readonly FinanceSummaryCardItem[] = useMemo(
    () => [
      {
        id: 'today-collection',
        label: "Today's Collection",
        labelLine1: 'Today',
        labelLine2: 'Collection',
        value: formatINR(metrics.todayCollection),
        valueColor: COLLECTION_MONEY_GREEN,
        renderIcon: () => <CollectionNotesRupeeIcon color={COLLECTION_MONEY_GREEN} />,
      },
      {
        id: 'this-month-collection',
        label: 'This Month Collection',
        labelLine1: 'This Month',
        labelLine2: 'Collection',
        value: formatINR(metrics.thisMonthCollection),
        valueColor: COLLECTION_MONEY_GREEN,
        renderIcon: () => <CollectionNotesRupeeIcon color={COLLECTION_MONEY_GREEN} />,
      },
      {
        id: 'previous-month-collection',
        label: 'Previous Month Collection',
        labelLine1: 'Prev Month',
        labelLine2: 'Collection',
        value: formatINR(metrics.previousMonthCollection),
        valueColor: COLLECTION_MONEY_GREEN,
        renderIcon: () => <CollectionNotesRupeeIcon color={COLLECTION_MONEY_GREEN} />,
      },
      {
        id: 'total-collection',
        label: 'Total Collection',
        labelLine1: 'Total',
        labelLine2: 'Collection',
        value: formatINR(metrics.totalCollection),
        valueColor: COLLECTION_MONEY_GREEN,
        renderIcon: () => <CollectionNotesRupeeIcon color={COLLECTION_MONEY_GREEN} />,
      },
    ],
    [metrics]
  );

  const refundsSummaryItems: readonly FinanceSummaryCardItem[] = useMemo(
    () => [
      {
        id: 'total-refunds',
        label: 'Total Refunds',
        labelLine1: 'Total',
        labelLine2: 'Refunds',
        value: formatINR(refundMetrics.totalRefunds),
        valueColor: REFUND_TEAL_GREEN,
        renderIcon: () => <RefundRupeeIcon color={REFUND_TEAL_GREEN} />,
      },
      {
        id: 'today-refunds',
        label: 'Today Refunds',
        labelLine1: 'Today',
        labelLine2: 'Refunds',
        value: formatINR(refundMetrics.todayRefunds),
        valueColor: REFUND_TEAL_GREEN,
        renderIcon: () => <RefundRupeeIcon color={REFUND_TEAL_GREEN} />,
      },
      {
        id: 'this-month-refunds',
        label: 'This Month Refunds',
        labelLine1: 'This Month',
        labelLine2: 'Refunds',
        value: formatINR(refundMetrics.thisMonthRefunds),
        valueColor: REFUND_TEAL_GREEN,
        renderIcon: () => <RefundRupeeIcon color={REFUND_TEAL_GREEN} />,
      },
      {
        id: 'previous-month-refunds',
        label: 'Previous Month Refunds',
        labelLine1: 'Prev Month',
        labelLine2: 'Refunds',
        value: formatINR(refundMetrics.previousMonthRefunds),
        valueColor: REFUND_TEAL_GREEN,
        renderIcon: () => <RefundRupeeIcon color={REFUND_TEAL_GREEN} />,
      },
    ],
    [refundMetrics]
  );

  const handlePressPendingTenant = (item: PendingDueTenantItem) => {
    router.push({
      pathname: '/tenants/[tenantId]',
      params: { tenantId: item.tenantId },
    });
  };

  const handlePressMarkAsPaid = (item: PendingDueTenantItem) => {
    router.push({
      pathname: '/finance/record-payment',
      params: {
        tenantId: item.tenantId,
        propertyId: item.propertyId,
        amount: String(Math.round(item.totalAmount)),
        ...(item.primaryDueId ? { dueId: item.primaryDueId } : {}),
      },
    });
  };

  const handlePressReminder = async (item: PendingDueTenantItem) => {
    const preferredPhone = item.whatsappNumber || item.phone;
    const url = buildWhatsAppDueSummaryReminderUrl({
      phone: preferredPhone,
      totalOutstandingAmount: item.totalAmount,
      numberOfPendingDues: item.dueCount,
      propertyName: item.propertyName,
    });

    if (!url) {
      setNotice({
        title: 'WhatsApp Number Missing',
        message: `No valid WhatsApp or phone number is saved for ${item.tenantName}. Add a valid 10-digit number in their profile to send a reminder.`,
      });
      return;
    }

    try {
      await Linking.openURL(url);
    } catch {
      setNotice({
        title: 'Unable to Open WhatsApp',
        message: 'WhatsApp could not be opened on this device.',
      });
    }
  };

  const handlePressShareReceipt = async (item: FinanceCollectionListItem) => {
    const preferredPhone = item.whatsappNumber || item.phone;
    const url = buildWhatsAppPaymentReceiptUrl({
      phone: preferredPhone,
      tenantName: item.tenantName,
      amountFormatted: formatINR(item.amount),
      paidDateLabel: item.paidDate ? formatShortDate(item.paidDate) : undefined,
      paymentMode: item.paymentMode === 'Bank' ? 'Bank Transfer' : item.paymentMode,
      receiptNumber: item.receiptNumber,
      receivedBy: item.receivedBy,
      propertyName: item.propertyName,
    });

    if (!url) {
      setNotice({
        title: 'WhatsApp Number Missing',
        message: `No valid WhatsApp or phone number is saved for ${item.tenantName}. Add a valid 10-digit number in their profile to share the receipt.`,
      });
      return;
    }

    try {
      await Linking.openURL(url);
    } catch {
      setNotice({
        title: 'Unable to Open WhatsApp',
        message: 'WhatsApp could not be opened on this device.',
      });
    }
  };

  const handlePressRefund = (item: FinanceRefundListItem) => {
    router.push({
      pathname: '/tenants/refund-details/[refundId]',
      params: { refundId: item.id },
    });
  };

  const handleAddNewProperty = () => {
    openAddPropertyModal();
  };

  const activeFilters =
    effectiveTab === 'due'
      ? duesFilters
      : effectiveTab === 'collection'
        ? collectionFilters
        : refundsFilters;

  const activeFilterCount = countActiveFinanceFilters(activeFilters, effectiveTab);
  const hasActiveFilters = activeFilterCount > 0;

  const handleApplyFilters = (next: FinanceFilterState) => {
    if (effectiveTab === 'due') {
      setDuesFilters(next);
    } else if (effectiveTab === 'collection') {
      setCollectionFilters(next);
    } else {
      setRefundsFilters(next);
    }
  };

  const hasProperties = properties.length > 0;
  const hasSearchQuery = searchQuery.trim().length > 0;

  const searchAccessibilityLabel =
    effectiveTab === 'due'
      ? 'Search tenants and due records'
      : effectiveTab === 'collection'
        ? 'Search collection records'
        : 'Search refund records';

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={styles.safeArea}>
      <BrandedTopSafeAreaTint />
      <StickyHeaderSurface gradientId="financeHeaderGrad" paddingBottom={12} gap={10}>
        <View style={styles.topHeader}>
          <Text style={styles.title}>Finance</Text>

          <Pressable
            onPress={() => setPropertySheetVisible(true)}
            accessibilityRole="button"
            accessibilityLabel={`Property: ${selectedPropertyLabel}. Tap to change property.`}
            style={({ pressed }) => [styles.propertyPill, pressed && styles.pressed]}>
            <Text
              style={styles.propertyPillText}
              numberOfLines={1}
              ellipsizeMode="tail">
              {selectedPropertyLabel}
            </Text>
            <ChevronDown
              size={15}
              color={Colors.light.textSecondary}
              strokeWidth={2.2}
              style={styles.propertyPillChevron}
            />
          </Pressable>
        </View>

        <FinanceTabs activeTab={effectiveTab} onChangeTab={handleChangeTab} />

        <FinanceSearchBar
          value={searchQuery}
          onChangeText={setSearchQuery}
          placeholder='Search "Raghav" or "Room 101"'
          accessibilityLabel={searchAccessibilityLabel}
          onPressFilter={() => setFilterSheetVisible(true)}
          hasActiveFilters={hasActiveFilters}
          filterAccessibilityLabel={`Filter ${effectiveTab === 'due' ? 'dues' : effectiveTab}`}
        />
      </StickyHeaderSurface>

      <View style={styles.scrollArea}>
        <ScrollView
          style={styles.scrollView}
          contentContainerStyle={styles.scrollContent}
          onScroll={handleScroll}
          scrollEventThrottle={32}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}>
          <BrandedBodyFade gradientId="financeBodyTopGradient" />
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
                  Add a property first to view dues, collections, and refunds.
                </Text>
              </View>
            ) : effectiveTab === 'due' ? (
              <View style={styles.tabBody}>
                <FinanceSummaryGrid items={duesSummaryItems} />

                <Pressable
                  onPress={() => {
                    if (selectedPropertyId && selectedPropertyId !== 'all') {
                      router.push({
                        pathname: '/finance/add-due',
                        params: { propertyId: selectedPropertyId },
                      });
                    } else {
                      router.push('/finance/add-due');
                    }
                  }}
                  accessibilityRole="button"
                  accessibilityLabel="Add New Due"
                  style={({ pressed }) => [styles.actionCard, pressed && styles.pressed]}>
                  <View style={styles.actionIconPlain}>
                    <IndianRupee size={20} color={Colors.light.text} strokeWidth={1.8} />
                  </View>
                  <Text style={styles.actionCardText}>Add New Due</Text>
                  <ChevronsRight size={20} color={Colors.light.text} strokeWidth={1.9} />
                </Pressable>

                <PendingDuesList
                  items={filteredPendingDues}
                  hasSearchQuery={hasSearchQuery}
                  hasActiveFilters={hasActiveFilters}
                  onPressTenant={handlePressPendingTenant}
                  onPressMarkAsPaid={handlePressMarkAsPaid}
                  onPressReminder={(item) => {
                    void handlePressReminder(item);
                  }}
                />
              </View>
            ) : effectiveTab === 'collection' ? (
              <View style={styles.tabBody}>
                <FinanceSummaryGrid items={collectionSummaryItems} />

                <Pressable
                  onPress={() => {
                    if (selectedPropertyId && selectedPropertyId !== 'all') {
                      router.push({
                        pathname: '/finance/record-payment',
                        params: { propertyId: selectedPropertyId },
                      });
                    } else {
                      router.push('/finance/record-payment');
                    }
                  }}
                  accessibilityRole="button"
                  accessibilityLabel="Record Payment"
                  style={({ pressed }) => [styles.actionCard, pressed && styles.pressed]}>
                  <View style={styles.actionIconPlain}>
                    <CreditCard size={20} color={Colors.light.text} strokeWidth={1.8} />
                  </View>
                  <Text style={styles.actionCardText}>Record Payment</Text>
                  <ChevronsRight size={20} color={Colors.light.text} strokeWidth={1.9} />
                </Pressable>

                <CollectedPaymentsList
                  items={filteredCollections}
                  hasSearchQuery={hasSearchQuery}
                  hasActiveFilters={hasActiveFilters}
                  onPressShareReceipt={(item) => {
                    void handlePressShareReceipt(item);
                  }}
                />
              </View>
            ) : (
              <View style={styles.tabBody}>
                <FinanceSummaryGrid items={refundsSummaryItems} />

                <RefundsList
                  items={filteredRefunds}
                  hasSearchQuery={hasSearchQuery}
                  hasActiveFilters={hasActiveFilters}
                  onPressRefund={handlePressRefund}
                />
              </View>
            )}

            {isDemoMode ? (
              <Text style={styles.mockFooterNote}>
                Mock data preview · Changes apply in memory for UI testing only.
              </Text>
            ) : null}
          </View>
        </ScrollView>

        <StickyHeaderBottomFade fadeId="financeHeaderFade" isScrolled={isScrolled} />
      </View>

      <FinanceFilterSheet
        visible={filterSheetVisible}
        mode={effectiveTab}
        filters={activeFilters}
        properties={properties}
        onApply={handleApplyFilters}
        onClose={() => setFilterSheetVisible(false)}
      />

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
    backgroundColor: STICKY_HEADER_TOP_COLOR,
  },
  scrollArea: {
    flex: 1,
    position: 'relative',
    backgroundColor: BrandedBackground.baseColor,
  },
  scrollView: {
    flex: 1,
    backgroundColor: BrandedBackground.baseColor,
  },
  scrollContent: {
    paddingBottom: 118,
  },
  topHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
    paddingTop: Spacing.two + 4,
  },
  title: {
    ...Typography.pageTitle,
    color: Colors.light.text,
  },
  propertyPill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    flexShrink: 1,
    minWidth: 0,
    gap: 8,
    maxWidth: '60%',
    minHeight: 40,
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: Colors.light.surface,
    borderWidth: 1,
    borderColor: Colors.light.primaryBorder,
  },
  propertyPillText: {
    flexShrink: 1,
    minWidth: 0,
    fontSize: 13.5,
    lineHeight: 18,
    fontWeight: '600',
    color: Colors.light.text,
  },
  propertyPillChevron: {
    flexShrink: 0,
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
    minHeight: 54,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 14,
    backgroundColor: Colors.light.surface,
    borderWidth: 1,
    borderColor: Colors.light.outline,
  },
  actionIconPlain: {
    width: 30,
    height: 30,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionCardText: {
    flex: 1,
    fontSize: 15,
    fontWeight: '500',
    color: Colors.light.text,
  },
  emptyCard: {
    backgroundColor: Colors.light.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.light.outline,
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
    fontSize: 13.5,
    lineHeight: 19.5,
    color: Colors.light.textSecondary,
    textAlign: 'center',
  },
  mockFooterNote: {
    fontSize: 11.5,
    lineHeight: 16,
    color: Colors.light.textSecondary,
    textAlign: 'center',
    paddingTop: Spacing.one,
  },
  pressed: {
    opacity: 0.74,
  },
});
