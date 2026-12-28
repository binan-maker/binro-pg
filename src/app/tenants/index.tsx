import { useRouter } from 'expo-router';
import { Building2, CalendarClock, ChevronDown, UserPlus } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import {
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
import { Colors, MaxContentWidth, Spacing } from '@/constants/theme';
import { usePropertySelection } from '@/context/property-context';
import { MOCK_HOME_DATASET } from '@/data/mock-home-data';
import {
  MOCK_ACTIVE_TENANT_STATUSES,
  MOCK_MOVED_OUT_TENANTS,
} from '@/data/mock-tenants-data';
import type {
  TenantStatusListItem,
  TenantsSectionTab,
} from '@/types/tenants';
import {
  buildTenantStatusSections,
  computeTenantsSummary,
} from '@/utils/tenants';

export default function TenantsScreen() {
  const router = useRouter();
  const {
    properties,
    selectedPropertyId,
    selectedPropertyLabel,
    selectProperty,
    financialRecords,
  } = usePropertySelection();

  const [activeSection, setActiveSection] = useState<TenantsSectionTab>('tenants');
  const [propertySheetVisible, setPropertySheetVisible] = useState(false);
  const [notice, setNotice] = useState<ActionNotice | null>(null);
  const [isLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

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

  const summary = useMemo(
    () =>
      computeTenantsSummary(
        activeDataset,
        MOCK_ACTIVE_TENANT_STATUSES,
        selectedPropertyId
      ),
    [activeDataset, selectedPropertyId]
  );

  const statusSections = useMemo(
    () =>
      buildTenantStatusSections(
        activeDataset,
        MOCK_ACTIVE_TENANT_STATUSES,
        MOCK_MOVED_OUT_TENANTS,
        selectedPropertyId
      ),
    [activeDataset, selectedPropertyId]
  );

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
    setNotice({
      title: 'Add New Property',
      message:
        'The Add Property screen route has not been created yet. It will be connected once property creation routes are built.',
    });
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
                <View>
                  <Text style={styles.brand}>BinRo PG</Text>
                  <Text style={styles.title}>Tenants</Text>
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

              <TenantsSectionTabs
                activeSection={activeSection}
                onChangeSection={setActiveSection}
              />
            </View>
          </View>

          <View style={styles.bodyInner}>
            <Pressable
              onPress={handlePressSearch}
              accessibilityRole="button"
              accessibilityLabel="Search tenants — specification pending"
              style={({ pressed }) => [pressed && styles.pressed]}>
              <View pointerEvents="none">
                <FinanceSearchBar
                  value=""
                  onChangeText={() => {}}
                  placeholder={
                    activeSection === 'tenants'
                      ? 'Search tenants (coming soon)...'
                      : 'Search next bookings (coming soon)...'
                  }
                  accessibilityLabel="Search input placeholder"
                />
              </View>
            </Pressable>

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

                <TenantStatusSection
                  title="Tenants Moved Out"
                  badgeLabel="Moved Out"
                  tone="moved_out"
                  items={statusSections.movedOut}
                  emptyTitle="No moved-out tenants"
                  emptyMessage={`There are no moved-out tenant records for ${selectedPropertyLabel}.`}
                  onPressItem={handlePressStatusTenant}
                />

                <TenantStatusSection
                  title="Tenants Ready to Move Out"
                  badgeLabel="Ready to Move Out"
                  tone="ready_to_move_out"
                  items={statusSections.readyToMoveOut}
                  emptyTitle="No tenants ready to move out"
                  emptyMessage={`There are no tenants currently marked ready to move out for ${selectedPropertyLabel}.`}
                  onPressItem={handlePressStatusTenant}
                />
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

            <Text style={styles.mockFooterNote}>
              Mock data preview · Sample records shown for UI testing only.
            </Text>
          </View>
        </ScrollView>

        <Pressable
          onPress={() => router.push('/tenants/add-tenant')}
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
    fontSize: 13,
    lineHeight: 19,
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
    fontSize: 16,
    fontWeight: '700',
    color: Colors.light.text,
    textAlign: 'center',
  },
  pendingMessage: {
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
  fab: {
    position: 'absolute',
    right: Spacing.three,
    bottom: Spacing.three,
    height: 52,
    paddingHorizontal: 18,
    borderRadius: 26,
    backgroundColor: Colors.light.primary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.two,
    ...Platform.select({
      ios: {
        shadowColor: '#0F172A',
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
  pressed: {
    opacity: 0.74,
  },
});
