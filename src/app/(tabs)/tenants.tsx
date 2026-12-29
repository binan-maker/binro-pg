import { useRouter } from 'expo-router';
import {
  Building2,
  CalendarClock,
  ChevronDown,
  Home,
  MessageCircle,
  Phone,
  SearchX,
  UserPlus,
  Users,
} from 'lucide-react-native';
import { useMemo, useState } from 'react';
import {
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { FinanceSearchBar } from '@/components/finance/finance-search-bar';
import {
  ActionNoticeModal,
  type ActionNotice,
} from '@/components/home/action-notice-modal';
import { PropertySelectionSheet } from '@/components/home/property-selection-sheet';
import { TenantStatusSection } from '@/components/tenants/tenant-status-section';
import { TenantsSectionTabs } from '@/components/tenants/tenants-section-tabs';
import {
  TenantsErrorState,
  TenantsLoadingState,
} from '@/components/tenants/tenants-state-views';
import { TenantsSummaryRow } from '@/components/tenants/tenants-summary-row';
import { Colors, MaxContentWidth, Spacing, Typography } from '@/constants/theme';
import { usePropertySelection } from '@/context/property-context';
import { MOCK_TENANTS } from '@/data/mock-home-data';
import { formatInrAmount } from '@/lib/room-form';
import { formatTenantPhone } from '@/lib/tenant-form';
import { ALL_PROPERTIES_ID } from '@/types/home';
import type {
  TenantStatusListItem,
  TenantsSectionTab,
} from '@/types/tenants';
import { filterByProperty } from '@/utils/finance';
import {
  buildTenantStatusSections,
  computeTenantsSummary,
  filterTenantsBySearch,
  matchesTenantSearch,
} from '@/utils/tenants';

const MOCK_TENANT_IDS = new Set(MOCK_TENANTS.map((tenant) => tenant.id));

function sanitizePhoneForDial(raw?: string): string | null {
  if (!raw) return null;
  const cleaned = raw.replace(/[^0-9+]/g, '');
  const digits = cleaned.replace(/[^0-9]/g, '');
  return digits.length >= 10 ? cleaned : null;
}

function sanitizePhoneForWhatsApp(raw?: string): string | null {
  if (!raw) return null;
  const digits = raw.replace(/[^0-9]/g, '');
  if (digits.length === 10) return `91${digits}`;
  if (digits.length >= 11 && digits.length <= 15) return digits;
  return null;
}

export default function TenantsScreen() {
  const router = useRouter();
  const {
    isDemoMode,
    properties,
    rooms,
    tenants,
    staff,
    activeTenantStatuses,
    movedOutTenants,
    selectedPropertyId,
    selectedPropertyLabel,
    selectProperty,
    openAddPropertyModal,
    financialRecords,
  } = usePropertySelection();

  const [activeSection, setActiveSection] = useState<TenantsSectionTab>('tenants');
  const [searchQuery, setSearchQuery] = useState('');
  const [propertySheetVisible, setPropertySheetVisible] = useState(false);
  const [notice, setNotice] = useState<ActionNotice | null>(null);
  const [isLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const activeDataset = useMemo(() => {
    const propertyIds = new Set(properties.map((p) => p.id));
    return {
      properties,
      rooms: rooms.filter((r) => propertyIds.has(r.propertyId)),
      tenants: tenants.filter(
        (t) => propertyIds.has(t.propertyId) && (isDemoMode || !MOCK_TENANT_IDS.has(t.id))
      ),
      staff: staff.filter((s) => propertyIds.has(s.propertyId)),
      financialRecords: financialRecords.filter((f) => propertyIds.has(f.propertyId)),
    };
  }, [isDemoMode, properties, rooms, tenants, staff, financialRecords]);

  const summary = useMemo(
    () =>
      computeTenantsSummary(
        activeDataset,
        activeTenantStatuses,
        selectedPropertyId
      ),
    [activeDataset, activeTenantStatuses, selectedPropertyId]
  );

  const statusSections = useMemo(
    () =>
      buildTenantStatusSections(
        activeDataset,
        activeTenantStatuses,
        movedOutTenants,
        selectedPropertyId
      ),
    [activeDataset, activeTenantStatuses, movedOutTenants, selectedPropertyId]
  );

  const activeTenantsList = useMemo(() => {
    const propertyMap = new Map(properties.map((p) => [p.id, p.name]));
    const statusMap = new Map(activeTenantStatuses.map((s) => [s.tenantId, s.status]));
    const dueByTenant = new Map<string, number>();

    for (const record of activeDataset.financialRecords) {
      if (record.type !== 'due' || !record.tenantId) continue;
      dueByTenant.set(record.tenantId, (dueByTenant.get(record.tenantId) ?? 0) + record.amount);
    }

    return filterByProperty(activeDataset.tenants, selectedPropertyId).map((tenant) => {
      const status = statusMap.get(tenant.id);
      const displayPhone =
        tenant.phone ||
        (tenant.phoneNumber
          ? formatTenantPhone(tenant.phoneCountryCode ?? '+91', tenant.phoneNumber)
          : undefined);
      return {
        tenant,
        propertyName: propertyMap.get(tenant.propertyId) ?? 'Property',
        displayPhone,
        pendingDueAmount: dueByTenant.get(tenant.id) ?? 0,
        statusLabel:
          status === 'notice'
            ? 'Under Notice'
            : status === 'ready_to_move_out'
              ? 'Ready to Move Out'
              : 'Active',
        isNotice: status === 'notice' || status === 'ready_to_move_out',
      };
    });
  }, [activeDataset.financialRecords, activeDataset.tenants, activeTenantStatuses, properties, selectedPropertyId]);

  const trimmedSearchQuery = searchQuery.trim();
  const isSearching = trimmedSearchQuery.length > 0;

  const filteredActiveTenants = useMemo(
    () =>
      isSearching
        ? activeTenantsList.filter((item) => matchesTenantSearch(item.tenant, searchQuery))
        : activeTenantsList,
    [activeTenantsList, isSearching, searchQuery]
  );

  const filteredMovedOutTenants = useMemo(
    () => filterTenantsBySearch(statusSections.movedOut, searchQuery),
    [statusSections.movedOut, searchQuery]
  );

  const filteredReadyToMoveOutTenants = useMemo(
    () => filterTenantsBySearch(statusSections.readyToMoveOut, searchQuery),
    [statusSections.readyToMoveOut, searchQuery]
  );

  const totalSearchMatches =
    filteredActiveTenants.length +
    filteredMovedOutTenants.length +
    filteredReadyToMoveOutTenants.length;

  const handleCall = async (phone?: string) => {
    const dialNumber = sanitizePhoneForDial(phone);
    if (!dialNumber) {
      setNotice({
        title: 'Phone Number Unavailable',
        message: 'A valid phone number is not available for this tenant.',
      });
      return;
    }
    try {
      const url = `tel:${dialNumber}`;
      const supported = await Linking.canOpenURL(url);
      if (!supported) {
        setNotice({
          title: 'Cannot Place Call',
          message: 'Phone calling is not supported on this device.',
        });
        return;
      }
      await Linking.openURL(url);
    } catch {
      setNotice({
        title: 'Cannot Place Call',
        message: 'Unable to open the phone dialer right now.',
      });
    }
  };

  const handleWhatsApp = async (phone?: string) => {
    const waNumber = sanitizePhoneForWhatsApp(phone);
    if (!waNumber) {
      setNotice({
        title: 'Phone Number Unavailable',
        message: 'A valid phone number is required to open WhatsApp.',
      });
      return;
    }
    try {
      const url = `https://wa.me/${waNumber}`;
      const supported = await Linking.canOpenURL(url);
      if (!supported) {
        setNotice({
          title: 'WhatsApp Unavailable',
          message: 'WhatsApp could not be opened on this device.',
        });
        return;
      }
      await Linking.openURL(url);
    } catch {
      setNotice({
        title: 'WhatsApp Unavailable',
        message: 'Unable to open WhatsApp right now.',
      });
    }
  };

  const handlePressSearch = () => {
    setNotice({
      title: 'Search — Specification Pending',
      message:
        'Search fields and filtering behaviour for Tenants and Next Booking will be finalized during detailed UI planning.',
      note: 'No search criteria have been invented or enabled yet.',
    });
  };

  const handlePressStatusTenant = (item: TenantStatusListItem) => {
    const statusLabel =
      item.status === 'ready_to_move_out' ? 'Ready to Move Out' : 'Moved Out';
    setNotice({
      title: item.name,
      message: `Room ${item.roomNumber} · ${item.bedLabel} · ${item.propertyName}\nStatus: ${statusLabel}`,
      note: 'The Tenant Details screen route has not been specified yet.',
    });
  };

  const handleAddNewProperty = () => {
    openAddPropertyModal();
  };

  const handlePressAddTenant = () => {
    if (selectedPropertyId && selectedPropertyId !== ALL_PROPERTIES_ID) {
      router.push({
        pathname: '/tenants/add-tenant',
        params: { propertyId: selectedPropertyId },
      });
      return;
    }
    router.push('/tenants/add-tenant');
  };

  const hasProperties = properties.length > 0;

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={styles.safeArea}>
      <View style={styles.container}>
        <ScrollView
          style={styles.scrollView}
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}>
          <View style={styles.topBand}>
            <View style={styles.topBandInner}>
              <View style={styles.topHeader}>
                <Text style={styles.title}>Tenants</Text>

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

              <TenantsSectionTabs
                activeSection={activeSection}
                onChangeSection={setActiveSection}
              />
            </View>
          </View>

          <View style={styles.bodyInner}>
            {activeSection === 'tenants' ? (
              <FinanceSearchBar
                value={searchQuery}
                onChangeText={setSearchQuery}
                placeholder='Search "Ahmed" or "Room 101"'
                accessibilityLabel='Search "Ahmed" or "Room 101"'
              />
            ) : (
              <Pressable
                onPress={handlePressSearch}
                accessibilityRole="button"
                accessibilityLabel="Search next bookings — specification pending"
                style={({ pressed }) => [pressed && styles.pressed]}>
                <View pointerEvents="none">
                  <FinanceSearchBar
                    value=""
                    onChangeText={() => {}}
                    placeholder="Search next bookings (coming soon)..."
                    accessibilityLabel="Search input placeholder"
                  />
                </View>
              </Pressable>
            )}

            {isLoading ? (
              <TenantsLoadingState />
            ) : errorMessage ? (
              <TenantsErrorState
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
                  Add a property first to view tenant counts, status lists, and upcoming bookings.
                </Text>
              </View>
            ) : activeSection === 'tenants' ? (
              <View style={styles.sectionBody}>
                <TenantsSummaryRow summary={summary} />

                {isSearching && totalSearchMatches === 0 ? (
                  <View style={styles.emptyCard}>
                    <View style={styles.emptyIconWrap}>
                      <SearchX size={22} color={Colors.light.primary} strokeWidth={1.9} />
                    </View>
                    <Text style={styles.emptyTitle}>No matching tenants</Text>
                    <Text style={styles.emptyMessage}>
                      No tenants match &ldquo;{trimmedSearchQuery}&rdquo; in {selectedPropertyLabel}.
                    </Text>
                    <Pressable
                      onPress={() => setSearchQuery('')}
                      accessibilityRole="button"
                      accessibilityLabel="Clear search"
                      style={({ pressed }) => [
                        styles.clearSearchButton,
                        pressed && styles.pressed,
                      ]}>
                      <Text style={styles.clearSearchButtonText}>Clear search</Text>
                    </Pressable>
                  </View>
                ) : (
                  <>
                    {filteredActiveTenants.length > 0 ? (
                      <View style={styles.activeList}>
                        {filteredActiveTenants.map(
                        ({
                          tenant,
                          propertyName,
                          displayPhone,
                          pendingDueAmount,
                          statusLabel,
                          isNotice,
                        }) => {
                          const initial = tenant.name.trim().charAt(0).toUpperCase() || 'T';
                          return (
                            <View key={tenant.id} style={styles.activeCard}>
                              <View style={styles.activeTopRow}>
                                <View style={styles.activeAvatar}>
                                  <Text style={styles.activeAvatarText}>{initial}</Text>
                                </View>
                                <View style={styles.activeInfo}>
                                  <View style={styles.activeNameRow}>
                                    <Text style={styles.activeName} numberOfLines={1}>
                                      {tenant.name}
                                    </Text>
                                    <View
                                      style={[
                                        styles.activeStatusBadge,
                                        isNotice ? styles.badgeDue : styles.badgeOk,
                                      ]}>
                                      <Text
                                        style={[
                                          styles.activeStatusText,
                                          isNotice ? styles.badgeDueText : styles.badgeOkText,
                                        ]}>
                                        {statusLabel}
                                      </Text>
                                    </View>
                                  </View>
                                  <View style={styles.activeMetaRow}>
                                    <Home size={12.5} color={Colors.light.primary} strokeWidth={2} />
                                    <Text style={styles.activeMeta} numberOfLines={1}>
                                      Room {tenant.roomNumber} · {tenant.bedLabel} · {propertyName}
                                    </Text>
                                  </View>
                                  {displayPhone ? (
                                    <Text style={styles.activeSubMeta} numberOfLines={1}>
                                      {displayPhone}
                                      {tenant.rentAmount !== undefined
                                        ? ` · ${formatInrAmount(tenant.rentAmount)}/mo`
                                        : ''}
                                    </Text>
                                  ) : null}
                                </View>
                              </View>

                              <View style={styles.activeFooterRow}>
                                <Text style={styles.activeDueLabel}>
                                  Pending Dues:{' '}
                                  <Text
                                    style={
                                      pendingDueAmount > 0
                                        ? styles.activeDueDanger
                                        : styles.activeDueOk
                                    }>
                                    {formatInrAmount(pendingDueAmount)}
                                  </Text>
                                </Text>

                                <View style={styles.activeIconActions}>
                                  <Pressable
                                    onPress={() => handleCall(displayPhone)}
                                    accessibilityRole="button"
                                    accessibilityLabel={`Call ${tenant.name}`}
                                    style={({ pressed }) => [
                                      styles.contactBtn,
                                      pressed && styles.pressed,
                                    ]}>
                                    <Phone size={15} color={Colors.light.primary} strokeWidth={2} />
                                  </Pressable>
                                  <Pressable
                                    onPress={() => handleWhatsApp(displayPhone)}
                                    accessibilityRole="button"
                                    accessibilityLabel={`WhatsApp ${tenant.name}`}
                                    style={({ pressed }) => [
                                      styles.contactBtn,
                                      styles.whatsappBtn,
                                      pressed && styles.pressed,
                                    ]}>
                                    <MessageCircle size={15} color={Colors.light.successText} strokeWidth={2} />
                                  </Pressable>
                                </View>
                              </View>
                            </View>
                          );
                        }
                      )}
                      </View>
                    ) : !isSearching ? (
                      <View style={styles.emptyCard}>
                        <View style={styles.emptyIconWrap}>
                          <Users size={22} color={Colors.light.primary} strokeWidth={1.8} />
                        </View>
                        <Text style={styles.emptyTitle}>No active tenants yet</Text>
                        <Text style={styles.emptyMessage}>
                          Tap Add Tenant to assign your first tenant to an available room.
                        </Text>
                      </View>
                    ) : null}

                    {!isSearching || filteredMovedOutTenants.length > 0 ? (
                      <TenantStatusSection
                        title="Tenants Moved Out"
                        badgeLabel="Moved Out"
                        tone="moved_out"
                        hideHeader
                        items={filteredMovedOutTenants}
                        emptyTitle="No moved-out tenants"
                        emptyMessage={`There are no moved-out tenant records for ${selectedPropertyLabel}.`}
                        onPressItem={handlePressStatusTenant}
                      />
                    ) : null}

                    {!isSearching || filteredReadyToMoveOutTenants.length > 0 ? (
                      <TenantStatusSection
                        title="Tenants Ready to Move Out"
                        badgeLabel="Ready to Move Out"
                        tone="ready_to_move_out"
                        items={filteredReadyToMoveOutTenants}
                        emptyTitle="No tenants ready to move out"
                        emptyMessage={`There are no tenants currently marked ready to move out for ${selectedPropertyLabel}.`}
                        onPressItem={handlePressStatusTenant}
                      />
                    ) : null}
                  </>
                )}
              </View>
            ) : (
              <View style={styles.sectionBody}>
                <View style={styles.pendingCard}>
                  <View style={styles.pendingIconWrap}>
                    <CalendarClock size={24} color={Colors.light.primary} strokeWidth={1.9} />
                  </View>
                  <Text style={styles.pendingTitle}>Next Booking — Specification Pending</Text>
                  <Text style={styles.pendingMessage}>
                    Booking fields, summary figures, and booking workflows have not yet been specified in PLAN.md. No placeholder bookings or unapproved actions are shown here.
                  </Text>
                </View>
              </View>
            )}

            {isDemoMode ? (
              <Text style={styles.mockFooterNote}>
                Mock data preview · Sample records shown for UI testing only.
              </Text>
            ) : null}
          </View>
        </ScrollView>

        <Pressable
          onPress={handlePressAddTenant}
          accessibilityRole="button"
          accessibilityLabel="Add Tenant"
          style={({ pressed }) => [styles.fab, pressed && styles.fabPressed]}>
          <UserPlus size={19} color={Colors.light.surface} strokeWidth={2.2} />
          <Text style={styles.fabLabel}>Add Tenant</Text>
        </Pressable>
      </View>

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
  container: {
    flex: 1,
    position: 'relative',
    backgroundColor: Colors.light.background,
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    paddingBottom: 96,
  },
  topBand: {
    width: '100%',
    backgroundColor: Colors.light.primaryMuted,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: Colors.light.primaryBorder,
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
  title: {
    ...Typography.pageTitle,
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
    borderColor: Colors.light.primaryBorder,
  },
  propertyPillText: {
    flexShrink: 1,
    fontSize: 13.5,
    lineHeight: 18,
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
  sectionBody: {
    gap: Spacing.three + 2,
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
    borderRadius: 24,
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
  pendingCard: {
    backgroundColor: Colors.light.surface,
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: Colors.light.border,
    paddingHorizontal: Spacing.four,
    paddingVertical: Spacing.five,
    alignItems: 'center',
    gap: Spacing.two + 2,
  },
  pendingIconWrap: {
    width: 54,
    height: 54,
    borderRadius: 27,
    backgroundColor: Colors.light.primaryMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pendingTitle: {
    ...Typography.sectionHeading,
    color: Colors.light.text,
    textAlign: 'center',
  },
  pendingMessage: {
    fontSize: 13.5,
    lineHeight: 20,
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
  fab: {
    position: 'absolute',
    right: Spacing.three,
    bottom: Spacing.three,
    minHeight: 50,
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderRadius: 25,
    backgroundColor: Colors.light.primary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.two,
    ...Platform.select({
      ios: {
        shadowColor: Colors.light.shadow,
        shadowOffset: { width: 0, height: 6 },
        shadowOpacity: 0.2,
        shadowRadius: 12,
      },
      android: {
        elevation: 6,
      },
      web: {
        boxShadow: '0 6px 16px rgba(15, 23, 42, 0.2)',
      },
    }),
  },
  fabPressed: {
    opacity: 0.85,
  },
  fabLabel: {
    fontSize: 15,
    fontWeight: '600',
    color: Colors.light.surface,
  },
  clearSearchButton: {
    marginTop: Spacing.one,
    paddingHorizontal: 14,
    paddingVertical: 8,
    minHeight: 36,
    borderRadius: 10,
    backgroundColor: Colors.light.primaryMuted,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: Colors.light.primaryBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  clearSearchButtonText: {
    fontSize: 13.5,
    fontWeight: '600',
    color: Colors.light.primary,
  },
  activeList: {
    gap: Spacing.two + 2,
  },
  activeCard: {
    backgroundColor: Colors.light.surface,
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: Colors.light.border,
    padding: 14,
    gap: 12,
  },
  activeTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  activeAvatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: Colors.light.primaryMuted,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  activeAvatarText: {
    fontSize: 16,
    fontWeight: '600',
    color: Colors.light.primary,
  },
  activeInfo: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  activeNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  activeName: {
    flex: 1,
    minWidth: 0,
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '600',
    color: Colors.light.text,
  },
  activeStatusBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
  },
  badgeOk: {
    backgroundColor: Colors.light.successMuted,
  },
  badgeDue: {
    backgroundColor: Colors.light.dueMuted,
  },
  activeStatusText: {
    fontSize: 11.5,
    lineHeight: 15,
    fontWeight: '600',
  },
  badgeOkText: {
    color: Colors.light.successText,
  },
  badgeDueText: {
    color: Colors.light.due,
  },
  activeMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  activeMeta: {
    flexShrink: 1,
    fontSize: 13,
    color: Colors.light.textSecondary,
    fontWeight: '500',
  },
  activeSubMeta: {
    fontSize: 12,
    color: Colors.light.textMuted,
    fontVariant: ['tabular-nums'],
  },
  activeFooterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: Colors.light.border,
  },
  activeDueLabel: {
    flex: 1,
    fontSize: 13,
    color: Colors.light.textSecondary,
  },
  activeDueOk: {
    fontWeight: '600',
    color: Colors.light.text,
    fontVariant: ['tabular-nums'],
  },
  activeDueDanger: {
    fontWeight: '600',
    color: Colors.light.expenseText,
    fontVariant: ['tabular-nums'],
  },
  activeIconActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  contactBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 1,
    borderColor: Colors.light.border,
    backgroundColor: Colors.light.background,
    alignItems: 'center',
    justifyContent: 'center',
  },
  whatsappBtn: {
    borderColor: Colors.light.successBorder,
    backgroundColor: Colors.light.successMuted,
  },
  pressed: {
    opacity: 0.74,
  },
});
