import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import {
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

import {
  ActionNoticeModal,
  type ActionNotice,
} from '@/components/home/action-notice-modal';
import { FinanceOverview } from '@/components/home/finance-overview';
import { GlobalSearchBar } from '@/components/home/global-search-bar';
import { HomeHeader } from '@/components/home/home-header';
import {
  HomeErrorState,
  HomeLoadingState,
} from '@/components/home/home-state-views';
import { OccupancyNoticeCard } from '@/components/home/occupancy-notice-card';
import { PropertySelectionSheet } from '@/components/home/property-selection-sheet';
import { PropertySelector } from '@/components/home/property-selector';
import {
  QuickActions,
  type QuickActionId,
} from '@/components/home/quick-actions';
import { QuickSummary } from '@/components/home/quick-summary';
import { QuickView } from '@/components/home/quick-view';
import { TenantUpdates } from '@/components/home/tenant-updates';
import { WhatsAppLogo } from '@/components/home/whatsapp-logo';
import { BINRO_WHATSAPP_SUPPORT_URL } from '@/constants/support';
import { Colors, MaxContentWidth, Spacing } from '@/constants/theme';
import { useAuth } from '@/context/auth-context';
import { usePropertySelection } from '@/context/property-context';
import { getVerifiedFirstName } from '@/lib/onboarding';
import { getVacantBeds } from '@/lib/room-form';
import type {
  FinanceFilter,
  FinanceSection,
  SearchResultItem,
} from '@/types/home';
import {
  computeFinanceMetrics,
  computeQuickSummary,
  computeQuickViewSummary,
  filterByProperty,
} from '@/utils/finance';
import { searchHomeRecords } from '@/utils/search';
import { computeTenantDepositBook } from '@/utils/tenant-details';
import { buildTenantStatusSections, computeTenantsSummary } from '@/utils/tenants';

// Home Screen top background gradient controls (matches This Month Due rupee colour: Colors.light.primaryAccent).
// Adjust HOME_GRADIENT_OPACITY up to darken or down to lighten (0 = white, 1 = solid blue).
const HOME_GRADIENT_START = Colors.light.primaryAccent; // '#3974E8'
const HOME_GRADIENT_OPACITY = 0.28;
const HOME_GRADIENT_JOIN_OPACITY = HOME_GRADIENT_OPACITY * 0.35;
const HOME_BODY_FADE_HEIGHT = 112;

const MISSING_ROUTE_MESSAGES: Partial<Record<QuickActionId, ActionNotice>> = {
  'add-tenant': {
    title: 'Add Tenant',
    message:
      'The Add Tenant screen route has not been created yet. It will be connected once that phase is approved.',
  },
  'record-payment': {
    title: 'Record Payment',
    message:
      'The Record Payment screen route has not been created yet. It will be connected once Finance sub-screens are built.',
  },
  'add-dues': {
    title: 'Add Dues',
    message:
      'The Add Dues screen route has not been created yet. It will be connected once Finance sub-screens are built.',
  },
  'add-staff': {
    title: 'Add Staff',
    message:
      'The Add Staff screen route has not been created yet. It will be connected once staff management routes are added.',
  },
  agreements: {
    title: 'Agreements',
    message:
      'The Agreements screen route has not been created yet.',
    note: 'Agreements functionality and workflow remain subject to product-scope confirmation (PLAN.md §3.7).',
  },
  'invite-staff': {
    title: 'Invite Staff',
    message:
      'The Staff Invitation screen route has not been created yet. It will be connected once staff management routes are added.',
  },
  'property-details': {
    title: 'Property Details',
    message:
      'The Property Details screen route has not been created yet. It will be connected once property sub-screens are added.',
  },
};

export default function HomeScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { user, profile } = useAuth();
  const verifiedFirstName = useMemo(
    () => getVerifiedFirstName(profile, user?.id),
    [profile, user?.id]
  );

  const {
    isDemoMode,
    properties,
    rooms,
    tenants,
    staff,
    selectedPropertyId,
    selectedPropertyLabel,
    selectProperty,
    openAddPropertyModal,
    setFinanceSection,
    financialRecords,
    activeTenantStatuses,
    movedOutTenants,
  } = usePropertySelection();

  const [isPropertySheetVisible, setIsPropertySheetVisible] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [financeFilter, setFinanceFilter] = useState<FinanceFilter>('all');
  const [notice, setNotice] = useState<ActionNotice | null>(null);
  const [isLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isScrolled, setIsScrolled] = useState(false);

  const handleScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const next = event.nativeEvent.contentOffset.y > 4;
    setIsScrolled((prev) => (prev === next ? prev : next));
  };

  const hasProperties = properties.length > 0;

  const activeDataset = useMemo(() => {
    const propertyIds = new Set(properties.map((p) => p.id));
    return {
      properties,
      rooms: rooms.filter((r) => propertyIds.has(r.propertyId)),
      tenants: tenants.filter((t) => propertyIds.has(t.propertyId)),
      staff: staff.filter((s) => propertyIds.has(s.propertyId)),
      financialRecords: financialRecords.filter((f) =>
        propertyIds.has(f.propertyId)
      ),
    };
  }, [properties, rooms, tenants, staff, financialRecords]);

  const financeMetrics = useMemo(
    () => computeFinanceMetrics(activeDataset.financialRecords, selectedPropertyId),
    [activeDataset.financialRecords, selectedPropertyId]
  );

  const quickSummary = useMemo(
    () => computeQuickSummary(activeDataset, selectedPropertyId),
    [activeDataset, selectedPropertyId]
  );

  const quickViewSummary = useMemo(
    () => computeQuickViewSummary(activeDataset, selectedPropertyId),
    [activeDataset, selectedPropertyId]
  );

  const occupancyNoticeSummary = useMemo(() => {
    const scopedRooms = filterByProperty(activeDataset.rooms, selectedPropertyId);
    const seenRoomIds = new Set<string>();
    let vacantBeds = 0;
    let totalBeds = 0;

    for (const room of scopedRooms) {
      if (seenRoomIds.has(room.id)) continue;
      seenRoomIds.add(room.id);
      vacantBeds += getVacantBeds(room);
      totalBeds += Number.isFinite(room.totalBeds) ? Math.max(0, Math.round(room.totalBeds)) : 0;
    }

    const tenantsSummary = computeTenantsSummary(
      activeDataset,
      activeTenantStatuses,
      selectedPropertyId
    );

    return {
      vacantBeds,
      totalBeds,
      noticeCount: tenantsSummary.noticeCount,
      totalTenantsCount: tenantsSummary.totalTenantsCount,
    };
  }, [activeDataset, activeTenantStatuses, selectedPropertyId]);

  const tenantUpdatesSummary = useMemo(() => {
    const statusSections = buildTenantStatusSections(
      activeDataset,
      activeTenantStatuses,
      movedOutTenants,
      selectedPropertyId
    );
    const scopedTenants = filterByProperty(activeDataset.tenants, selectedPropertyId);
    let pendingDepositPaise = 0;

    for (const tenant of scopedTenants) {
      const book = computeTenantDepositBook(tenant, activeDataset.financialRecords);
      if (book.stillDuePaise > 0) {
        pendingDepositPaise += book.stillDuePaise;
      } else if (book.configuredTotalPaise === 0) {
        for (const due of book.pendingDues) {
          if (due.category === 'Security Deposit' && due.amount > 0) {
            pendingDepositPaise +=
              typeof due.amountPaise === 'number' && Number.isSafeInteger(due.amountPaise)
                ? due.amountPaise
                : Math.round(due.amount * 100);
          }
        }
      }
    }

    return {
      // No 'ready_to_move_in' status or Next Booking store exists in the current data model yet.
      readyToMoveInCount: 0,
      readyToMoveOutCount: statusSections.readyToMoveOut.length,
      pendingDepositAmount: pendingDepositPaise / 100,
    };
  }, [activeDataset, activeTenantStatuses, movedOutTenants, selectedPropertyId]);

  const searchResults = useMemo(
    () => searchHomeRecords(searchQuery, selectedPropertyId, activeDataset),
    [searchQuery, selectedPropertyId, activeDataset]
  );

  const navigateToFinanceSection = (section: FinanceSection) => {
    setFinanceSection(section);
    router.navigate({
      pathname: '/(tabs)/finance',
      params: { section },
    });
  };

  const handlePressWhatsAppSupport = async () => {
    try {
      await Linking.openURL(BINRO_WHATSAPP_SUPPORT_URL);
    } catch {
      setNotice({
        title: 'Unable to Open WhatsApp',
        message: 'Could not open WhatsApp Support right now. Please try again on a device with WhatsApp or a web browser.',
      });
    }
  };

  const handlePressAddProperty = () => {
    openAddPropertyModal();
  };

  const handleSelectSearchResult = (item: SearchResultItem) => {
    if (item.kind === 'tenant') {
      setNotice({
        title: item.title,
        message: `${item.subtitle}\n\nThe Tenant Details screen route has not been created yet.`,
      });
      return;
    }
    if (item.kind === 'room') {
      setNotice({
        title: item.title,
        message: `${item.subtitle}\n\nThe Room Details screen route has not been created yet.`,
      });
      return;
    }
    selectProperty(item.propertyId);
    setSearchQuery('');
  };

  const handleQuickAction = (actionId: QuickActionId) => {
    if (actionId === 'add-tenant') {
      if (selectedPropertyId && selectedPropertyId !== 'all') {
        router.push({
          pathname: '/tenants/add-tenant',
          params: { propertyId: selectedPropertyId },
        });
      } else {
        router.push('/tenants/add-tenant');
      }
      return;
    }
    if (actionId === 'record-payment') {
      if (selectedPropertyId && selectedPropertyId !== 'all') {
        router.push({
          pathname: '/finance/record-payment',
          params: { propertyId: selectedPropertyId },
        });
      } else {
        router.push('/finance/record-payment');
      }
      return;
    }
    if (actionId === 'view-dues') {
      navigateToFinanceSection('due');
      return;
    }
    if (actionId === 'view-collection') {
      navigateToFinanceSection('collection');
      return;
    }

    const pendingNotice = MISSING_ROUTE_MESSAGES[actionId];
    if (pendingNotice) {
      setNotice(pendingNotice);
    }
  };

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={styles.safeArea}>
      {insets.top > 0 ? (
        <View
          pointerEvents="none"
          style={[
            styles.safeAreaTint,
            {
              height: insets.top,
              backgroundColor: HOME_GRADIENT_START,
              opacity: HOME_GRADIENT_OPACITY,
            },
          ]}
        />
      ) : null}
      <View style={styles.homeHeaderWrapper}>
        <View style={StyleSheet.absoluteFill} pointerEvents="none">
          <Svg width="100%" height="100%" preserveAspectRatio="none">
            <Defs>
              <LinearGradient id="homeTopGradient" x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0" stopColor={HOME_GRADIENT_START} stopOpacity={HOME_GRADIENT_OPACITY} />
                <Stop offset="0.25" stopColor={HOME_GRADIENT_START} stopOpacity={HOME_GRADIENT_OPACITY * 0.8} />
                <Stop offset="0.5" stopColor={HOME_GRADIENT_START} stopOpacity={HOME_GRADIENT_OPACITY * 0.625} />
                <Stop offset="0.75" stopColor={HOME_GRADIENT_START} stopOpacity={HOME_GRADIENT_OPACITY * 0.475} />
                <Stop offset="1" stopColor={HOME_GRADIENT_START} stopOpacity={HOME_GRADIENT_JOIN_OPACITY} />
              </LinearGradient>
            </Defs>
            <Rect x="0" y="0" width="100%" height="100%" fill="url(#homeTopGradient)" />
          </Svg>
        </View>

        <View style={styles.homeHeaderInner}>
          <HomeHeader
            firstName={verifiedFirstName}
            propertySelector={
              <PropertySelector
                selectedLabel={
                  hasProperties ? selectedPropertyLabel : 'Add Property'
                }
                hasProperties={hasProperties}
                onPress={() => setIsPropertySheetVisible(true)}
              />
            }
            onPressProfile={() => router.navigate('/settings')}
            onPressNotifications={() =>
              setNotice({
                title: 'Notifications',
                message:
                  'The Notifications screen route has not been created yet. It will be connected in an upcoming phase.',
              })
            }
          />

          <GlobalSearchBar
            query={searchQuery}
            onChangeQuery={setSearchQuery}
            results={searchResults}
            onSelectResult={handleSelectSearchResult}
          />
        </View>
      </View>

      <View style={styles.scrollArea}>
        <ScrollView
          style={styles.scrollView}
          contentContainerStyle={[
            styles.scrollContent,
            { paddingBottom: 162 + Math.max(insets.bottom, 10) },
          ]}
          onScroll={handleScroll}
          scrollEventThrottle={32}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}>
          <View style={styles.scrollContentBackdrop} pointerEvents="none">
            <Svg width="100%" height="100%" preserveAspectRatio="none">
              <Defs>
                <LinearGradient id="homeBodyTopGradient" x1="0" y1="0" x2="0" y2="1">
                  <Stop offset="0" stopColor={HOME_GRADIENT_START} stopOpacity={HOME_GRADIENT_JOIN_OPACITY} />
                  <Stop offset="0.25" stopColor={HOME_GRADIENT_START} stopOpacity={HOME_GRADIENT_JOIN_OPACITY * 0.68} />
                  <Stop offset="0.5" stopColor={HOME_GRADIENT_START} stopOpacity={HOME_GRADIENT_JOIN_OPACITY * 0.4} />
                  <Stop offset="0.75" stopColor={HOME_GRADIENT_START} stopOpacity={HOME_GRADIENT_JOIN_OPACITY * 0.17} />
                  <Stop offset="1" stopColor={HOME_GRADIENT_START} stopOpacity="0" />
                </LinearGradient>
              </Defs>
              <Rect x="0" y="0" width="100%" height="100%" fill="url(#homeBodyTopGradient)" />
            </Svg>
          </View>

          <View style={styles.bodyInner}>
            {isLoading ? (
              <View style={styles.paddedBlock}>
                <HomeLoadingState />
              </View>
            ) : errorMessage ? (
              <View style={styles.paddedBlock}>
                <HomeErrorState
                  message={errorMessage}
                  onRetry={() => setErrorMessage(null)}
                />
              </View>
            ) : (
              <>
                <FinanceOverview
                  metrics={financeMetrics}
                  selectedFilter={financeFilter}
                  onChangeFilter={setFinanceFilter}
                  onPressMetric={(section) => navigateToFinanceSection(section)}
                />

                <QuickSummary
                  summary={quickSummary}
                  onPressTenants={() => router.navigate('/(tabs)/tenants')}
                  onPressBeds={() => router.navigate('/(tabs)/property')}
                  onPressStaff={() =>
                    setNotice({
                      title: 'Staff Management',
                      message:
                        'The Staff Management screen route has not been created yet. It will be connected once staff routes are added.',
                    })
                  }
                  onPressDues={() => navigateToFinanceSection('due')}
                />

                <QuickActions onPressAction={handleQuickAction} />

                <View style={styles.quickViewStack}>
                  <QuickView
                    data={quickViewSummary}
                    onViewDues={() => navigateToFinanceSection('due')}
                    onNotice={setNotice}
                  />

                  <OccupancyNoticeCard
                    vacantBeds={occupancyNoticeSummary.vacantBeds}
                    totalBeds={occupancyNoticeSummary.totalBeds}
                    noticeCount={occupancyNoticeSummary.noticeCount}
                    totalTenantsCount={occupancyNoticeSummary.totalTenantsCount}
                    onPressVacantBeds={() => router.navigate('/(tabs)/property')}
                    onPressNoticePeriod={() => router.navigate('/(tabs)/tenants')}
                  />
                </View>

                <TenantUpdates
                  readyToMoveInCount={tenantUpdatesSummary.readyToMoveInCount}
                  readyToMoveOutCount={tenantUpdatesSummary.readyToMoveOutCount}
                  pendingDepositAmount={tenantUpdatesSummary.pendingDepositAmount}
                  onPressMoveOut={() => router.navigate('/(tabs)/tenants')}
                  onPressPendingDeposit={() => navigateToFinanceSection('due')}
                />

                {isDemoMode ? (
                  <Text style={styles.mockFooterNote}>
                    Mock data preview · All displayed figures and records are sample UI data.
                  </Text>
                ) : null}
              </>
            )}
          </View>
        </ScrollView>

        {isScrolled ? (
          <View style={styles.scrolledEdgeFade} pointerEvents="none">
            <Svg width="100%" height="100%" preserveAspectRatio="none">
              <Defs>
                <LinearGradient id="homeScrolledEdgeFade" x1="0" y1="0" x2="0" y2="1">
                  <Stop offset="0" stopColor={HOME_GRADIENT_START} stopOpacity={HOME_GRADIENT_JOIN_OPACITY} />
                  <Stop offset="0.5" stopColor={HOME_GRADIENT_START} stopOpacity={HOME_GRADIENT_JOIN_OPACITY * 0.35} />
                  <Stop offset="1" stopColor={HOME_GRADIENT_START} stopOpacity="0" />
                </LinearGradient>
              </Defs>
              <Rect x="0" y="0" width="100%" height="100%" fill="url(#homeScrolledEdgeFade)" />
            </Svg>
          </View>
        ) : null}
      </View>

      <Pressable
        onPress={handlePressWhatsAppSupport}
        accessibilityRole="button"
        accessibilityLabel="Contact BinRo PG Support on WhatsApp"
        accessibilityHint="Opens WhatsApp chat with BinRo PG Support"
        style={({ pressed }) => [
          styles.whatsappFab,
          { bottom: Math.max(insets.bottom, 10) + 90 },
          pressed && styles.whatsappFabPressed,
        ]}>
        <WhatsAppLogo size={31} variant="official" bubbleColor="#FFFFFF" />
      </Pressable>

      <PropertySelectionSheet
        visible={isPropertySheetVisible}
        properties={properties}
        selectedPropertyId={selectedPropertyId}
        onClose={() => setIsPropertySheetVisible(false)}
        onSelect={selectProperty}
        onAddNewProperty={handlePressAddProperty}
      />

      <ActionNoticeModal notice={notice} onClose={() => setNotice(null)} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#FFFFFF',
  },
  safeAreaTint: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
  },
  homeHeaderWrapper: {
    width: '100%',
    alignItems: 'center',
    paddingHorizontal: Spacing.three,
    backgroundColor: '#FFFFFF',
    zIndex: 10,
  },
  homeHeaderInner: {
    width: '100%',
    maxWidth: MaxContentWidth,
    paddingBottom: 12,
    gap: 12,
  },
  scrollArea: {
    flex: 1,
    position: 'relative',
    backgroundColor: '#FFFFFF',
  },
  scrollView: {
    flex: 1,
    backgroundColor: '#FFFFFF',
  },
  scrollContentBackdrop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: HOME_BODY_FADE_HEIGHT,
  },
  scrolledEdgeFade: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 18,
    zIndex: 5,
  },
  scrollContent: {
    paddingBottom: 118,
  },
  bodyInner: {
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
    paddingTop: 14,
    gap: 20,
  },
  paddedBlock: {
    paddingHorizontal: Spacing.three,
  },
  quickViewStack: {
    gap: 12,
  },
  mockFooterNote: {
    fontSize: 11,
    lineHeight: 16,
    color: Colors.light.textSecondary,
    textAlign: 'center',
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.one,
  },
  whatsappFab: {
    position: 'absolute',
    right: Spacing.three,
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: '#25D366',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 20,
    ...Platform.select({
      ios: {
        shadowColor: Colors.light.shadow,
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.22,
        shadowRadius: 10,
      },
      android: {
        elevation: 6,
      },
      web: {
        boxShadow: '0 4px 12px rgba(15, 23, 42, 0.22)',
      },
    }),
  },
  whatsappFabPressed: {
    opacity: 0.88,
    transform: [{ scale: 0.96 }],
  },
});
