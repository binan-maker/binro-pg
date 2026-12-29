import { useRouter } from 'expo-router';
import { Info, User, Users } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { FinanceFormScreenHeader } from '@/components/finance/finance-form-screen-header';
import { FinanceSearchBar } from '@/components/finance/finance-search-bar';
import { Colors, MaxContentWidth, Spacing } from '@/constants/theme';
import { usePropertySelection } from '@/context/property-context';
import { filterByProperty } from '@/utils/finance';

export default function RecordPaymentScreen() {
  const router = useRouter();
  const { isDemoMode, properties, tenants, selectedPropertyId, selectedPropertyLabel } =
    usePropertySelection();

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedTenantId, setSelectedTenantId] = useState<string | null>(null);

  const propertyMap = useMemo(
    () => new Map(properties.map((p) => [p.id, p.name])),
    [properties]
  );

  const scopedTenants = useMemo(
    () => filterByProperty(tenants, selectedPropertyId),
    [tenants, selectedPropertyId]
  );

  const filteredTenants = useMemo(() => {
    const normalized = searchQuery.trim().toLowerCase();
    if (!normalized) return scopedTenants;
    return scopedTenants.filter((tenant) => {
      const propertyName = propertyMap.get(tenant.propertyId) ?? '';
      return `${tenant.name} room ${tenant.roomNumber} ${tenant.bedLabel} ${propertyName}`
        .toLowerCase()
        .includes(normalized);
    });
  }, [scopedTenants, searchQuery, propertyMap]);

  const selectedTenant = useMemo(
    () => scopedTenants.find((t) => t.id === selectedTenantId) ?? null,
    [scopedTenants, selectedTenantId]
  );

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={styles.safeArea}>
      <View style={styles.container}>
        <FinanceFormScreenHeader
          title="Record Payment"
          subtitle={`Scope: ${selectedPropertyLabel}`}
          onBack={() => router.back()}
        />

        <ScrollView
          style={styles.scroll}
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}>
          {/* 1. Search bar for finding tenants */}
          <FinanceSearchBar
            value={searchQuery}
            onChangeText={setSearchQuery}
            placeholder="Search tenant or room number..."
            accessibilityLabel="Search tenants to record payment"
          />

          {/* 2 & 3. Tenant list and selection */}
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Select Tenant</Text>

            {filteredTenants.length > 0 ? (
              <View style={styles.listStack}>
                {filteredTenants.map((tenant) => {
                  const selected = tenant.id === selectedTenantId;
                  const propertyName = propertyMap.get(tenant.propertyId) ?? 'Property';

                  return (
                    <Pressable
                      key={tenant.id}
                      onPress={() => setSelectedTenantId(tenant.id)}
                      accessibilityRole="radio"
                      accessibilityState={{ checked: selected }}
                      accessibilityLabel={`${tenant.name}, Room ${tenant.roomNumber}, ${propertyName}`}
                      style={({ pressed }) => [
                        styles.tenantCard,
                        selected && styles.tenantCardSelected,
                        pressed && styles.pressed,
                      ]}>
                      <View
                        style={[
                          styles.avatar,
                          selected && styles.avatarSelected,
                        ]}>
                        <User
                          size={20}
                          color={selected ? Colors.light.surface : Colors.light.primary}
                          strokeWidth={2}
                        />
                      </View>
                      <View style={styles.tenantInfo}>
                        <Text
                          style={[styles.tenantName, selected && styles.tenantNameSelected]}
                          numberOfLines={1}>
                          {tenant.name}
                        </Text>
                        <Text style={styles.tenantMeta} numberOfLines={1}>
                          Room {tenant.roomNumber} · {tenant.bedLabel} · {propertyName}
                        </Text>
                      </View>
                      <View style={[styles.radioOuter, selected && styles.radioOuterSelected]}>
                        {selected ? <View style={styles.radioInner} /> : null}
                      </View>
                    </Pressable>
                  );
                })}
              </View>
            ) : (
              <View style={styles.emptyCard}>
                <View style={styles.emptyIcon}>
                  <Users size={22} color={Colors.light.primary} strokeWidth={1.9} />
                </View>
                <Text style={styles.emptyTitle}>No tenants found</Text>
                <Text style={styles.emptyMessage}>
                  {searchQuery.trim()
                    ? isDemoMode
                      ? 'No mock tenants match your search under the selected property.'
                      : 'No tenants match your search under the selected property.'
                    : isDemoMode
                      ? 'No mock tenants exist under the selected property.'
                      : 'No tenants exist under the selected property.'}
                </Text>
              </View>
            )}
          </View>

          {/* 4. Payment recording interface for the selected tenant */}
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Payment Details</Text>
            <View style={styles.paymentPanel}>
              <View style={styles.panelHeader}>
                <View style={styles.infoIconWrap}>
                  <Info size={20} color={Colors.light.primary} strokeWidth={2} />
                </View>
                <View style={styles.panelHeaderText}>
                  <Text style={styles.panelTitle}>
                    {selectedTenant ? selectedTenant.name : 'No tenant selected'}
                  </Text>
                  <Text style={styles.panelSubtitle}>
                    {selectedTenant
                      ? `Room ${selectedTenant.roomNumber} · ${selectedTenant.bedLabel} · ${propertyMap.get(selectedTenant.propertyId) ?? 'Property'}`
                      : 'Select a tenant from the list above to continue.'}
                  </Text>
                </View>
              </View>

              <View style={styles.specNotice}>
                <Text style={styles.specNoticeTitle}>
                  Payment fields awaiting product specification
                </Text>
                <Text style={styles.specNoticeText}>
                  Payment amount inputs, payment methods, transaction reference fields, and date rules are not yet defined in PLAN.md §4.3. No unapproved fields or mock payments are submitted here.
                </Text>
              </View>
            </View>
          </View>
        </ScrollView>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: Colors.light.background,
    alignItems: 'center',
  },
  container: {
    flex: 1,
    width: '100%',
    maxWidth: MaxContentWidth,
    paddingHorizontal: Spacing.three,
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    paddingTop: Spacing.two,
    paddingBottom: Spacing.five,
    gap: Spacing.three,
  },
  section: {
    gap: Spacing.two + 2,
  },
  sectionTitle: {
    fontSize: 16,
    lineHeight: 21,
    fontWeight: '600',
    color: Colors.light.text,
  },
  listStack: {
    gap: Spacing.two + 2,
  },
  tenantCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: Colors.light.surface,
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: Colors.light.border,
    paddingHorizontal: 14,
    paddingVertical: 13,
  },
  tenantCardSelected: {
    backgroundColor: Colors.light.primaryMuted,
    borderColor: Colors.light.primary,
    borderWidth: 1,
  },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: Colors.light.primaryMuted,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  avatarSelected: {
    backgroundColor: Colors.light.primary,
  },
  tenantInfo: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  tenantName: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '600',
    color: Colors.light.text,
  },
  tenantNameSelected: {
    color: Colors.light.primary,
  },
  tenantMeta: {
    fontSize: 12.5,
    lineHeight: 17,
    color: Colors.light.textSecondary,
  },
  radioOuter: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 1.8,
    borderColor: Colors.light.borderStrong,
    backgroundColor: Colors.light.surface,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  radioOuterSelected: {
    borderColor: Colors.light.primary,
  },
  radioInner: {
    width: 11,
    height: 11,
    borderRadius: 5.5,
    backgroundColor: Colors.light.primary,
  },
  emptyCard: {
    backgroundColor: Colors.light.surface,
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: Colors.light.border,
    padding: Spacing.four,
    alignItems: 'center',
    gap: Spacing.two,
  },
  emptyIcon: {
    width: 44,
    height: 44,
    borderRadius: 14,
    backgroundColor: Colors.light.primaryMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyTitle: {
    fontSize: 16,
    lineHeight: 22,
    fontWeight: '600',
    color: Colors.light.text,
  },
  emptyMessage: {
    fontSize: 13.5,
    lineHeight: 19.5,
    color: Colors.light.textSecondary,
    textAlign: 'center',
  },
  paymentPanel: {
    backgroundColor: Colors.light.surface,
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: Colors.light.border,
    padding: Spacing.three + 2,
    gap: Spacing.three,
  },
  panelHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two + 2,
  },
  infoIconWrap: {
    width: 42,
    height: 42,
    borderRadius: 12,
    backgroundColor: Colors.light.primaryMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  panelHeaderText: {
    flex: 1,
    gap: 2,
  },
  panelTitle: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '600',
    color: Colors.light.text,
  },
  panelSubtitle: {
    fontSize: 12.5,
    lineHeight: 17.5,
    color: Colors.light.textSecondary,
  },
  specNotice: {
    backgroundColor: Colors.light.background,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: Colors.light.border,
    padding: Spacing.three,
    gap: 4,
  },
  specNoticeTitle: {
    fontSize: 13.5,
    fontWeight: '600',
    color: Colors.light.primary,
  },
  specNoticeText: {
    fontSize: 12.5,
    lineHeight: 18.5,
    color: Colors.light.textSecondary,
  },
  pressed: {
    opacity: 0.72,
  },
});
