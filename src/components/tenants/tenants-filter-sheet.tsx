import { useEffect, useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import {
  SplitFilterCheckboxRow,
  SplitFilterRadioRow,
  SplitFilterSectionHeader,
  SplitFilterSheet,
  type SplitFilterCategory,
} from '@/components/ui/split-filter-sheet';
import { Colors } from '@/constants/theme';
import { TENANT_GENDER_OPTIONS, TENANT_RENTAL_TYPE_OPTIONS } from '@/lib/tenant-form';
import type { MockProperty, TenantGender, TenantRentalType } from '@/types/home';
import type {
  TenantDepositFilter,
  TenantDueFilter,
  TenantMoveOutFilter,
  TenantSortBy,
  TenantStatusFilter,
  TenantsFilterState,
} from '@/types/tenants';
import { countActiveTenantFilters, createDefaultTenantFilters } from '@/utils/tenants';

type TenantFilterCategoryId =
  | 'properties'
  | 'rooms'
  | 'status'
  | 'dues'
  | 'deposit'
  | 'move_out'
  | 'gender'
  | 'stay_type'
  | 'sort_by';

const STATUS_OPTIONS: readonly { id: TenantStatusFilter; label: string }[] = [
  { id: 'all', label: 'All tenants' },
  { id: 'active', label: 'Active' },
  { id: 'notice', label: 'Under Notice' },
  { id: 'ready_to_move_out', label: 'Ready to Move Out' },
];

const DUE_OPTIONS: readonly { id: TenantDueFilter; label: string }[] = [
  { id: 'all', label: 'All tenants' },
  { id: 'has_dues', label: 'Has pending dues' },
  { id: 'no_dues', label: 'No pending dues' },
];

const DEPOSIT_OPTIONS: readonly { id: TenantDepositFilter; label: string }[] = [
  { id: 'all', label: 'All tenants' },
  { id: 'has_held', label: 'Deposit held' },
  { id: 'pending_collection', label: 'Deposit due to collect' },
  { id: 'settled_zero', label: 'No held or pending deposit' },
];

const MOVE_OUT_OPTIONS: readonly { id: TenantMoveOutFilter; label: string }[] = [
  { id: 'all', label: 'All tenants' },
  { id: 'has_scheduled_date', label: 'Move-out date scheduled' },
  { id: 'no_scheduled_date', label: 'No move-out date' },
];

const SORT_OPTIONS: readonly { id: TenantSortBy; label: string }[] = [
  { id: 'name_asc', label: 'Name (A–Z)' },
  { id: 'name_desc', label: 'Name (Z–A)' },
  { id: 'joining_newest', label: 'Newest join date' },
  { id: 'joining_oldest', label: 'Oldest join date' },
  { id: 'dues_high', label: 'Highest dues first' },
  { id: 'rent_high', label: 'Highest rent first' },
  { id: 'rent_low', label: 'Lowest rent first' },
];

export function TenantsFilterSheet({
  visible,
  filters,
  properties,
  availableRooms,
  onApply,
  onClose,
}: {
  visible: boolean;
  filters: TenantsFilterState;
  properties: readonly MockProperty[];
  availableRooms: readonly string[];
  onApply: (next: TenantsFilterState) => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState<TenantsFilterState>(filters);
  const [activeCategory, setActiveCategory] = useState<TenantFilterCategoryId>('properties');

  useEffect(() => {
    if (visible) {
      setDraft({
        ...filters,
        propertyIds: [...filters.propertyIds],
        roomNumbers: [...filters.roomNumbers],
        genders: [...filters.genders],
        rentalTypes: [...filters.rentalTypes],
      });
      setActiveCategory('properties');
    }
  }, [visible, filters]);

  const categories: readonly SplitFilterCategory[] = useMemo(
    () => [
      { id: 'properties', label: 'Properties', isActive: draft.propertyIds.length > 0 },
      { id: 'rooms', label: 'Room no.', isActive: draft.roomNumbers.length > 0 },
      { id: 'status', label: 'Status', isActive: draft.status !== 'all' },
      { id: 'dues', label: 'Due status', isActive: draft.dueStatus !== 'all' },
      { id: 'deposit', label: 'Deposit', isActive: draft.depositStatus !== 'all' },
      { id: 'move_out', label: 'Move out', isActive: draft.moveOut !== 'all' },
      { id: 'gender', label: 'Gender', isActive: draft.genders.length > 0 },
      { id: 'stay_type', label: 'Stay type', isActive: draft.rentalTypes.length > 0 },
      { id: 'sort_by', label: 'Sort by', isActive: draft.sortBy !== 'name_asc' },
    ],
    [draft]
  );

  const toggleProperty = (id: string) => {
    setDraft((prev) => ({
      ...prev,
      propertyIds: prev.propertyIds.includes(id)
        ? prev.propertyIds.filter((item) => item !== id)
        : [...prev.propertyIds, id],
    }));
  };

  const toggleRoom = (room: string) => {
    setDraft((prev) => ({
      ...prev,
      roomNumbers: prev.roomNumbers.includes(room)
        ? prev.roomNumbers.filter((item) => item !== room)
        : [...prev.roomNumbers, room],
    }));
  };

  const toggleGender = (gender: TenantGender) => {
    setDraft((prev) => ({
      ...prev,
      genders: prev.genders.includes(gender)
        ? prev.genders.filter((item) => item !== gender)
        : [...prev.genders, gender],
    }));
  };

  const toggleRentalType = (rentalType: TenantRentalType) => {
    setDraft((prev) => ({
      ...prev,
      rentalTypes: prev.rentalTypes.includes(rentalType)
        ? prev.rentalTypes.filter((item) => item !== rentalType)
        : [...prev.rentalTypes, rentalType],
    }));
  };

  return (
    <SplitFilterSheet
      visible={visible}
      title="Filter tenants"
      categories={categories}
      activeCategoryId={activeCategory}
      onSelectCategory={(id) => setActiveCategory(id as TenantFilterCategoryId)}
      canReset={countActiveTenantFilters(draft) > 0}
      onReset={() => setDraft(createDefaultTenantFilters())}
      onApply={() => {
        onApply(draft);
        onClose();
      }}
      onClose={onClose}>
      {activeCategory === 'properties' ? (
        <View>
          <SplitFilterSectionHeader
            title="Properties"
            subtitle={draft.propertyIds.length === 0 ? 'Showing all' : `${draft.propertyIds.length} selected`}
            actionLabel="All"
            onAction={() => setDraft((prev) => ({ ...prev, propertyIds: [] }))}
          />
          <SplitFilterCheckboxRow
            label="All Properties"
            checked={draft.propertyIds.length === 0}
            onPress={() => setDraft((prev) => ({ ...prev, propertyIds: [] }))}
          />
          {properties.map((prop) => (
            <SplitFilterCheckboxRow
              key={prop.id}
              label={prop.name}
              checked={draft.propertyIds.includes(prop.id)}
              onPress={() => toggleProperty(prop.id)}
            />
          ))}
        </View>
      ) : null}

      {activeCategory === 'rooms' ? (
        <View>
          <SplitFilterSectionHeader
            title="Room numbers"
            subtitle={draft.roomNumbers.length === 0 ? 'Showing all' : `${draft.roomNumbers.length} selected`}
            actionLabel="All"
            onAction={() => setDraft((prev) => ({ ...prev, roomNumbers: [] }))}
          />
          {availableRooms.length === 0 ? (
            <Text style={styles.emptyHint}>No rooms available yet.</Text>
          ) : (
            availableRooms.map((roomNo) => (
              <SplitFilterCheckboxRow
                key={roomNo}
                label={`Room ${roomNo}`}
                checked={draft.roomNumbers.includes(roomNo)}
                onPress={() => toggleRoom(roomNo)}
              />
            ))
          )}
        </View>
      ) : null}

      {activeCategory === 'status' ? (
        <View>
          <SplitFilterSectionHeader title="Tenant status" />
          {STATUS_OPTIONS.map((opt) => (
            <SplitFilterRadioRow
              key={opt.id}
              label={opt.label}
              selected={draft.status === opt.id}
              onPress={() => setDraft((prev) => ({ ...prev, status: opt.id }))}
            />
          ))}
        </View>
      ) : null}

      {activeCategory === 'dues' ? (
        <View>
          <SplitFilterSectionHeader title="Due status" />
          {DUE_OPTIONS.map((opt) => (
            <SplitFilterRadioRow
              key={opt.id}
              label={opt.label}
              selected={draft.dueStatus === opt.id}
              onPress={() => setDraft((prev) => ({ ...prev, dueStatus: opt.id }))}
            />
          ))}
        </View>
      ) : null}

      {activeCategory === 'deposit' ? (
        <View>
          <SplitFilterSectionHeader title="Security deposit" />
          {DEPOSIT_OPTIONS.map((opt) => (
            <SplitFilterRadioRow
              key={opt.id}
              label={opt.label}
              selected={draft.depositStatus === opt.id}
              onPress={() => setDraft((prev) => ({ ...prev, depositStatus: opt.id }))}
            />
          ))}
        </View>
      ) : null}

      {activeCategory === 'move_out' ? (
        <View>
          <SplitFilterSectionHeader title="Move out" />
          {MOVE_OUT_OPTIONS.map((opt) => (
            <SplitFilterRadioRow
              key={opt.id}
              label={opt.label}
              selected={draft.moveOut === opt.id}
              onPress={() => setDraft((prev) => ({ ...prev, moveOut: opt.id }))}
            />
          ))}
        </View>
      ) : null}

      {activeCategory === 'gender' ? (
        <View>
          <SplitFilterSectionHeader
            title="Gender"
            actionLabel="All"
            onAction={() => setDraft((prev) => ({ ...prev, genders: [] }))}
          />
          {TENANT_GENDER_OPTIONS.map((gender) => (
            <SplitFilterCheckboxRow
              key={gender}
              label={gender}
              checked={draft.genders.includes(gender)}
              onPress={() => toggleGender(gender)}
            />
          ))}
        </View>
      ) : null}

      {activeCategory === 'stay_type' ? (
        <View>
          <SplitFilterSectionHeader
            title="Stay type"
            actionLabel="All"
            onAction={() => setDraft((prev) => ({ ...prev, rentalTypes: [] }))}
          />
          {TENANT_RENTAL_TYPE_OPTIONS.map((type) => (
            <SplitFilterCheckboxRow
              key={type}
              label={type}
              checked={draft.rentalTypes.includes(type)}
              onPress={() => toggleRentalType(type)}
            />
          ))}
        </View>
      ) : null}

      {activeCategory === 'sort_by' ? (
        <View>
          <SplitFilterSectionHeader title="Sort by" />
          {SORT_OPTIONS.map((opt) => (
            <SplitFilterRadioRow
              key={opt.id}
              label={opt.label}
              selected={draft.sortBy === opt.id}
              onPress={() => setDraft((prev) => ({ ...prev, sortBy: opt.id }))}
            />
          ))}
        </View>
      ) : null}
    </SplitFilterSheet>
  );
}

const styles = StyleSheet.create({
  emptyHint: {
    fontSize: 13.5,
    color: Colors.light.textMuted,
    paddingVertical: 14,
  },
});
