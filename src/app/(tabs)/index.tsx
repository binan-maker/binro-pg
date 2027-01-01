import { useRouter } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Keyboard,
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

import {
  ActionNoticeModal,
  type ActionNotice,
} from '@/components/home/action-notice-modal';
import { FinanceOverview } from '@/components/home/finance-overview';
import { GlobalSearchBar, HomeSearchResults } from '@/components/home/global-search-bar';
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
import {
  BrandedBodyFade,
  BrandedHeaderGradient,
  BrandedScrolledEdgeFade,
  BrandedTopSafeAreaTint,
} from '@/components/ui/branded-screen-background';
import { BINRO_WHATSAPP_SUPPORT_URL } from '@/constants/support';
import { BrandedBackground, Colors, MaxContentWidth, Spacing } from '@/constants/theme';
import { usePropertySelection } from '@/context/property-context';
import { useOwnerProfileSettings } from '@/hooks/use-owner-profile-settings';
import {
  trackAppLaunchFailed,
  trackHomeLoadingStarted,
  trackHomeScreenReady,
} from '@/lib/launch-analytics';
import { getVerifiedFirstName } from '@/lib/onboarding';
import { getVacantBeds } from '@/lib/room-form';
import { getStaffAssignedPropertyIds, evaluateStaffPropertyAccess } from '@/lib/staff';
import { resolveTenantAvatarUri } from '@/lib/tenant-image-storage';
import type {
  FinanceFilter,
  FinanceSection,
  SearchResultItem,
  StaffPermissionKey,
} from '@/types/home';
import {
  computeFinanceMetrics,
  computeQuickSummary,
  computeQuickViewSummary,
  filterByProperty,
} from '@/utils/finance';
import {
  searchHomeActions,
  searchHomeRecords,
  type HomeSearchActionItem,
} from '@/utils/search';
import { computeTenantDepositBook } from '@/utils/tenant-details';
import { buildTenantStatusSections, computeTenantsSummary } from '@/utils/tenants';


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
};

export default function HomeScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const {
    ownerId,
    profile,
    overrides,
    effectiveFullName,
    effectiveAvatarRef,
  } = useOwnerProfileSettings();
  const displayFirstName = useMemo(() => {
    if (!ownerId) return null;
    const overrideFirst = overrides?.fullName?.trim().split(/\s+/)[0];
    if (overrideFirst) return overrideFirst;
    const verified = getVerifiedFirstName(profile, ownerId);
    if (verified) return verified;
    const trimmed = effectiveFullName.trim();
    if (!trimmed || trimmed === 'Owner') return null;
    return trimmed.split(/\s+/)[0] || null;
  }, [ownerId, overrides?.fullName, profile, effectiveFullName]);
  const ownerAvatarUri = useMemo(
    () => (ownerId ? resolveTenantAvatarUri(effectiveAvatarRef) : null),
    [ownerId, effectiveAvatarRef]
  );

  const {
    isDemoMode,
    properties,
    rooms,
    tenants,
    staff,
    activeStaffMembership,
    activeStaffMember,
    hasStaffPermission,
    exitStaffSimulation,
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
  const homeBodyReadyReportedRef = useRef(false);
  const scrollViewRef = useRef<ScrollView>(null);

  useEffect(() => {
    if (!ownerId || isDemoMode) return;
    trackHomeLoadingStarted(ownerId);
  }, [ownerId, isDemoMode]);

  useEffect(() => {
    if (errorMessage) {
      trackAppLaunchFailed('home', 'home_error', ownerId ?? null);
    }
  }, [errorMessage, ownerId]);

  const handleHomeBodyLayout = () => {
    if (homeBodyReadyReportedRef.current || !ownerId || isDemoMode || isLoading || errorMessage) {
      return;
    }
    homeBodyReadyReportedRef.current = true;
    const targetOwnerId = ownerId;
    const idleFn = (
      globalThis as {
        requestIdleCallback?: (cb: () => void, opts?: { timeout?: number }) => number;
      }
    ).requestIdleCallback;

    requestAnimationFrame(() => {
      if (typeof idleFn === 'function') {
        idleFn(() => trackHomeScreenReady(targetOwnerId), { timeout: 500 });
      } else {
        setTimeout(() => trackHomeScreenReady(targetOwnerId), 0);
      }
    });
  };

  const handleScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const next = event.nativeEvent.contentOffset.y > 4;
    setIsScrolled((prev) => (prev === next ? prev : next));
  };

  const scopedProperties = useMemo(() => {
    if (!activeStaffMembership) return properties;
    return properties.filter((p) =>
      evaluateStaffPropertyAccess(activeStaffMembership, p.id)
    );
  }, [properties, activeStaffMembership]);

  const effectiveSelectedPropertyId = useMemo(() => {
    if (!activeStaffMembership) return selectedPropertyId;
    if (selectedPropertyId === 'all') return 'all';
    return evaluateStaffPropertyAccess(activeStaffMembership, selectedPropertyId)
      ? selectedPropertyId
      : 'all';
  }, [activeStaffMembership, selectedPropertyId]);

  const hasProperties = scopedProperties.length > 0;

  const activeDataset = useMemo(() => {
    const propertyIds = new Set(scopedProperties.map((p) => p.id));
    const propertyIdList = Array.from(propertyIds);
    return {
      properties: scopedProperties,
      rooms: rooms.filter((r) => propertyIds.has(r.propertyId)),
      tenants: tenants.filter((t) => propertyIds.has(t.propertyId)),
      staff: staff.filter(
        (s) =>
          s.allPropertiesAccess ||
          propertyIds.has(s.propertyId) ||
          getStaffAssignedPropertyIds(s, propertyIdList).length > 0
      ),
      financialRecords: financialRecords.filter((f) =>
        propertyIds.has(f.propertyId)
      ),
    };
  }, [scopedProperties, rooms, tenants, staff, financialRecords]);

  const requirePermission = (
    key: StaffPermissionKey,
    actionLabel: string
  ): boolean => {
    if (hasStaffPermission(key)) return true;
    setNotice({
      title: 'Access Restricted',
      message: `Your current staff role does not have permission to ${actionLabel}.`,
    });
    return false;
  };

  const financeMetrics = useMemo(
    () => computeFinanceMetrics(activeDataset.financialRecords, effectiveSelectedPropertyId),
    [activeDataset.financialRecords, effectiveSelectedPropertyId]
  );

  const quickSummary = useMemo(
    () => computeQuickSummary(activeDataset, effectiveSelectedPropertyId),
    [activeDataset, effectiveSelectedPropertyId]
  );

  const quickViewSummary = useMemo(
    () => computeQuickViewSummary(activeDataset, effectiveSelectedPropertyId),
    [activeDataset, effectiveSelectedPropertyId]
  );

  const occupancyNoticeSummary = useMemo(() => {
    const scopedRooms = filterByProperty(activeDataset.rooms, effectiveSelectedPropertyId);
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
      effectiveSelectedPropertyId
    );

    return {
      vacantBeds,
      totalBeds,
      noticeCount: tenantsSummary.noticeCount,
      totalTenantsCount: tenantsSummary.totalTenantsCount,
    };
  }, [activeDataset, activeTenantStatuses, effectiveSelectedPropertyId]);

  const tenantUpdatesSummary = useMemo(() => {
    const statusSections = buildTenantStatusSections(
      activeDataset,
      activeTenantStatuses,
      movedOutTenants,
      effectiveSelectedPropertyId
    );
    const scopedTenants = filterByProperty(activeDataset.tenants, effectiveSelectedPropertyId);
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
  }, [activeDataset, activeTenantStatuses, movedOutTenants, effectiveSelectedPropertyId]);

  const hasSearchQuery = searchQuery.trim().length > 0;

  useEffect(() => {
    if (hasSearchQuery) {
      scrollViewRef.current?.scrollTo({ y: 0, animated: false });
    }
  }, [hasSearchQuery]);

  const searchResults = useMemo(
    () => searchHomeRecords(searchQuery, effectiveSelectedPropertyId, activeDataset),
    [searchQuery, effectiveSelectedPropertyId, activeDataset]
  );

  const searchActionResults = useMemo(
    () => searchHomeActions(searchQuery, hasStaffPermission),
    [searchQuery, hasStaffPermission]
  );

  const navigateToFinanceSection = (section: FinanceSection) => {
    if (!requirePermission('viewFinance', 'view finance details')) return;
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
    Keyboard.dismiss();
    if (item.kind === 'tenant') {
      if (!requirePermission('viewTenants', 'view tenant details')) return;
      setSearchQuery('');
      router.push({
        pathname: '/tenants/[tenantId]',
        params: { tenantId: item.id },
      });
      return;
    }
    if (item.kind === 'room') {
      if (!requirePermission('viewProperties', 'view room details')) return;
      setSearchQuery('');
      router.push({
        pathname: '/property/[roomId]',
        params: { roomId: item.id },
      });
      return;
    }
    selectProperty(item.propertyId);
    setSearchQuery('');
  };

  const handleSelectSearchAction = (action: HomeSearchActionItem) => {
    Keyboard.dismiss();
    if (action.permission && !requirePermission(action.permission, action.title.toLowerCase())) {
      return;
    }
    const propertyParams =
      effectiveSelectedPropertyId && effectiveSelectedPropertyId !== 'all'
        ? { propertyId: effectiveSelectedPropertyId }
        : undefined;

    setSearchQuery('');

    switch (action.id) {
      case 'add-tenant':
        router.push(
          propertyParams
            ? { pathname: '/tenants/add-tenant', params: propertyParams }
            : '/tenants/add-tenant'
        );
        return;
      case 'record-payment':
        router.push(
          propertyParams
            ? { pathname: '/finance/record-payment', params: propertyParams }
            : '/finance/record-payment'
        );
        return;
      case 'add-due':
        router.push(
          propertyParams
            ? { pathname: '/finance/add-due', params: propertyParams }
            : '/finance/add-due'
        );
        return;
      case 'add-expense':
        router.push('/finance/add-expense');
        return;
      case 'view-dues':
        navigateToFinanceSection('due');
        return;
      case 'view-collections':
        navigateToFinanceSection('collection');
        return;
      case 'view-expenses':
        navigateToFinanceSection('expenses');
        return;
      case 'view-tenants':
        router.navigate('/(tabs)/tenants');
        return;
      case 'add-room':
        router.push('/property/add-room');
        return;
      case 'property-details':
        router.navigate('/(tabs)/property');
        return;
      case 'new-booking':
        router.push({
          pathname: '/tenants/add-tenant',
          params: { mode: 'booking', ...(propertyParams ?? {}) },
        });
        return;
      case 'move-in-history':
        router.push('/bookings/history');
        return;
      case 'manage-staff':
        router.push(
          propertyParams
            ? { pathname: '/staff', params: propertyParams }
            : '/staff'
        );
        return;
      case 'invite-staff':
        router.push(
          propertyParams
            ? { pathname: '/staff/add-staff', params: propertyParams }
            : '/staff/add-staff'
        );
        return;
      case 'notifications':
        router.push('/notifications');
        return;
      case 'settings':
        router.navigate('/settings');
        return;
      case 'edit-profile':
        router.push('/settings/edit-profile');
        return;
      case 'business-profile':
        router.push('/settings/business-profile');
        return;
      case 'help-support':
        router.push('/settings/support');
        return;
    }
  };

  const handleQuickAction = (actionId: QuickActionId) => {
    if (actionId === 'add-tenant') {
      if (!requirePermission('addTenants', 'add tenants')) return;
      if (effectiveSelectedPropertyId && effectiveSelectedPropertyId !== 'all') {
        router.push({
          pathname: '/tenants/add-tenant',
          params: { propertyId: effectiveSelectedPropertyId },
        });
      } else {
        router.push('/tenants/add-tenant');
      }
      return;
    }
    if (actionId === 'record-payment') {
      if (!requirePermission('recordPayments', 'record payments')) return;
      if (effectiveSelectedPropertyId && effectiveSelectedPropertyId !== 'all') {
        router.push({
          pathname: '/finance/record-payment',
          params: { propertyId: effectiveSelectedPropertyId },
        });
      } else {
        router.push('/finance/record-payment');
      }
      return;
    }
    if (actionId === 'add-dues') {
      if (!requirePermission('addDues', 'add dues')) return;
      if (effectiveSelectedPropertyId && effectiveSelectedPropertyId !== 'all') {
        router.push({
          pathname: '/finance/add-due',
          params: { propertyId: effectiveSelectedPropertyId },
        });
      } else {
        router.push('/finance/add-due');
      }
      return;
    }
    if (actionId === 'add-staff') {
      if (!requirePermission('viewStaff', 'manage staff')) return;
      if (effectiveSelectedPropertyId && effectiveSelectedPropertyId !== 'all') {
        router.push({
          pathname: '/staff',
          params: { propertyId: effectiveSelectedPropertyId },
        });
      } else {
        router.push('/staff');
      }
      return;
    }
    if (actionId === 'invite-staff') {
      if (!requirePermission('inviteStaff', 'invite staff')) return;
      if (effectiveSelectedPropertyId && effectiveSelectedPropertyId !== 'all') {
        router.push({
          pathname: '/staff/add-staff',
          params: { propertyId: effectiveSelectedPropertyId },
        });
      } else {
        router.push('/staff/add-staff');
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
    if (actionId === 'property-details') {
      if (!requirePermission('viewProperties', 'view properties')) return;
      router.navigate('/(tabs)/property');
      return;
    }
    if (actionId === 'agreements') {
      router.push('/agreements');
      return;
    }

    const pendingNotice = MISSING_ROUTE_MESSAGES[actionId];
    if (pendingNotice) {
      setNotice(pendingNotice);
    }
  };

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={styles.safeArea}>
      <BrandedTopSafeAreaTint />
      <View style={styles.homeHeaderWrapper}>
        <BrandedHeaderGradient gradientId="homeTopGradient" />

        <View style={styles.homeHeaderInner}>
          <HomeHeader
            firstName={displayFirstName}
            avatarUri={ownerAvatarUri}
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
            onPressNotifications={() => router.push('/notifications')}
          />

          <GlobalSearchBar
            query={searchQuery}
            onChangeQuery={setSearchQuery}
          />
        </View>
      </View>

      <View style={styles.scrollArea}>
        <ScrollView
          ref={scrollViewRef}
          style={styles.scrollView}
          contentContainerStyle={[
            styles.scrollContent,
            { paddingBottom: 162 + Math.max(insets.bottom, 10) },
          ]}
          onScroll={handleScroll}
          scrollEventThrottle={32}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          showsVerticalScrollIndicator={false}>
          <BrandedBodyFade gradientId="homeBodyTopGradient" />

          <View style={styles.bodyInner} onLayout={handleHomeBodyLayout}>
            {hasSearchQuery ? (
              <HomeSearchResults
                query={searchQuery}
                records={searchResults}
                actions={searchActionResults}
                onSelectRecord={handleSelectSearchResult}
                onSelectAction={handleSelectSearchAction}
                onClearQuery={() => setSearchQuery('')}
              />
            ) : isLoading ? (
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
                {activeStaffMembership ? (
                  <View style={styles.staffPreviewBanner}>
                    <Text style={styles.staffPreviewBannerText} numberOfLines={1}>
                      {`Viewing as ${activeStaffMember?.name ?? activeStaffMembership.email} (${activeStaffMembership.roleName})`}
                    </Text>
                    <Pressable
                      onPress={exitStaffSimulation}
                      hitSlop={8}
                      accessibilityRole="button"
                      style={styles.staffPreviewExitBtn}>
                      <Text style={styles.staffPreviewExitText}>Exit Preview</Text>
                    </Pressable>
                  </View>
                ) : null}

                {hasStaffPermission('viewFinance') ? (
                  <FinanceOverview
                    metrics={financeMetrics}
                    selectedFilter={financeFilter}
                    onChangeFilter={setFinanceFilter}
                    onPressMetric={(section) => navigateToFinanceSection(section)}
                  />
                ) : null}

                <QuickSummary
                  summary={quickSummary}
                  onPressTenants={() => {
                    if (!requirePermission('viewTenants', 'view tenants')) return;
                    router.navigate('/(tabs)/tenants');
                  }}
                  onPressBeds={() => {
                    if (!requirePermission('viewProperties', 'view properties')) return;
                    router.navigate('/(tabs)/property');
                  }}
                  onPressStaff={() => {
                    if (!requirePermission('viewStaff', 'view staff')) return;
                    if (effectiveSelectedPropertyId && effectiveSelectedPropertyId !== 'all') {
                      router.push({
                        pathname: '/staff',
                        params: { propertyId: effectiveSelectedPropertyId },
                      });
                    } else {
                      router.push('/staff');
                    }
                  }}
                  onPressDues={() => navigateToFinanceSection('due')}
                />

                <QuickActions onPressAction={handleQuickAction} />

                <View style={styles.quickViewStack}>
                  {hasStaffPermission('viewFinance') ? (
                    <QuickView
                      data={quickViewSummary}
                      onViewDues={() => navigateToFinanceSection('due')}
                      onNotice={setNotice}
                    />
                  ) : null}

                  <OccupancyNoticeCard
                    vacantBeds={occupancyNoticeSummary.vacantBeds}
                    totalBeds={occupancyNoticeSummary.totalBeds}
                    noticeCount={occupancyNoticeSummary.noticeCount}
                    totalTenantsCount={occupancyNoticeSummary.totalTenantsCount}
                    onPressVacantBeds={() => {
                      if (!requirePermission('viewProperties', 'view properties')) return;
                      router.navigate('/(tabs)/property');
                    }}
                    onPressNoticePeriod={() => {
                      if (!requirePermission('viewTenants', 'view tenants')) return;
                      router.navigate('/(tabs)/tenants');
                    }}
                  />
                </View>

                <TenantUpdates
                  readyToMoveInCount={tenantUpdatesSummary.readyToMoveInCount}
                  readyToMoveOutCount={tenantUpdatesSummary.readyToMoveOutCount}
                  pendingDepositAmount={tenantUpdatesSummary.pendingDepositAmount}
                  onPressMoveOut={() => {
                    if (!requirePermission('viewTenants', 'view tenants')) return;
                    router.navigate('/(tabs)/tenants');
                  }}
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

        {isScrolled ? <BrandedScrolledEdgeFade gradientId="homeScrolledEdgeFade" /> : null}
      </View>

      {!hasSearchQuery ? (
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
      ) : null}

      <PropertySelectionSheet
        visible={isPropertySheetVisible}
        properties={scopedProperties}
        selectedPropertyId={effectiveSelectedPropertyId}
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
    backgroundColor: BrandedBackground.baseColor,
  },
  homeHeaderWrapper: {
    width: '100%',
    alignItems: 'center',
    paddingHorizontal: Spacing.three,
    backgroundColor: BrandedBackground.baseColor,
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
    backgroundColor: BrandedBackground.baseColor,
  },
  scrollView: {
    flex: 1,
    backgroundColor: BrandedBackground.baseColor,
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
  staffPreviewBanner: {
    marginHorizontal: Spacing.three,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: '#1E3A8A',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  staffPreviewBannerText: {
    flex: 1,
    fontSize: 13,
    fontWeight: '600',
    color: '#FFFFFF',
  },
  staffPreviewExitBtn: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    backgroundColor: 'rgba(255,255,255,0.2)',
  },
  staffPreviewExitText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#FFFFFF',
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
