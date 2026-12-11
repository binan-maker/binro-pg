import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, RefreshControl, StyleSheet, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';

import { ScreenContainer, ScreenHeader } from '@/components/layout';
import {
  AppButton,
  AppIcon,
  AppInput,
  AppText,
  EmptyState,
  ErrorState,
  LoadingState,
  SectionHeader,
  StatusBadge,
  SurfaceCard,
} from '@/components/ui';
import { LayoutConstants, Radii, Spacing } from '@/constants/theme';
import { useAccess, usePermissions } from '@/features/access';
import { formatIndianPhoneDisplay } from '@/features/auth';
import {
  type AllocatableTenantOption,
  type AvailableBedOption,
  STAY_NOTES_MAX_LENGTH,
  StayDateField,
  type StayRecord,
  buildAvailableBedOptions,
  getTodayIndianIsoDate,
  normalizeRouteUuidParam,
  normalizeStayNotes,
  resolveStayResultForActiveProperty,
  useStays,
  validateAllocationInput,
} from '@/features/stays';
import { OccupancyStatusBanner, useStructure } from '@/features/structure';
import { useTheme } from '@/hooks/use-theme';
import {
  APP_ROUTES,
  buildRoomRoute,
  buildTenantDetailRoute,
  buildTransferStayRoute,
} from '@/types/navigation';
import { formatIsoDateToIndian } from '@/utils/format';

export default function AllocateStayScreen() {
  const { colors } = useTheme();
  const params = useLocalSearchParams<{
    tenantId?: string | string[];
    bedId?: string | string[];
  }>();

  const tenantParam = normalizeRouteUuidParam(params.tenantId);
  const bedParam = normalizeRouteUuidParam(params.bedId);
  const hasInvalidRouteParam =
    (tenantParam.provided && !tenantParam.valid) ||
    (bedParam.provided && !bedParam.valid);

  const { activeProperty } = useAccess();
  const permissions = usePermissions();
  const {
    buildings,
    floors,
    rooms,
    beds,
    activeStays,
    occupancyStatus,
    loadStatus: structureLoadStatus,
    occupancyError,
    isRefreshing: isStructureRefreshing,
    refreshStructure,
  } = useStructure();
  const {
    isMutating,
    loadAllocatableTenants,
    loadTenantSummary,
    allocateTenant,
    clearActionError,
  } = useStays();

  const submitGuardRef = useRef(false);

  const [isLoadingData, setIsLoadingData] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [allocatableTenants, setAllocatableTenants] = useState<
    AllocatableTenantOption[]
  >([]);
  const [preselectedTenant, setPreselectedTenant] = useState<{
    id: string;
    fullName: string;
    phoneE164: string | null;
    status: 'active' | 'archived';
    activeStay: StayRecord | null;
  } | null>(null);

  const [selectedTenantId, setSelectedTenantId] = useState<string>(
    tenantParam.valid ? tenantParam.value : ''
  );
  const [selectedBedId, setSelectedBedId] = useState<string>(
    bedParam.valid ? bedParam.value : ''
  );
  const [tenantSearch, setTenantSearch] = useState('');
  const [bedSearch, setBedSearch] = useState('');
  const [checkInDate, setCheckInDate] = useState(() => getTodayIndianIsoDate());
  const [notes, setNotes] = useState('');

  const [tenantError, setTenantError] = useState<string | undefined>(undefined);
  const [bedError, setBedError] = useState<string | undefined>(undefined);
  const [dateError, setDateError] = useState<string | undefined>(undefined);
  const [notesError, setNotesError] = useState<string | undefined>(undefined);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isAmbiguousError, setIsAmbiguousError] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isRefreshingAll, setIsRefreshingAll] = useState(false);

  const [allocatedResult, setAllocatedResult] = useState<{
    stay: StayRecord;
    tenantName: string;
    bedOption: AvailableBedOption;
    reconciled: boolean;
  } | null>(null);

  const activePropertyId = activeProperty?.id ?? null;
  const hasAccess = Boolean(activeProperty && permissions.hasPropertyAccess);
  const canManage = permissions.canManageTenants;

  const loadScreenData = useCallback(async () => {
    if (!hasAccess || !activePropertyId || !canManage || hasInvalidRouteParam) {
      await Promise.resolve();
      setIsLoadingData(false);
      return;
    }

    if (tenantParam.provided && tenantParam.valid) {
      const res = await loadTenantSummary(tenantParam.value);
      if (!res.ok) {
        setPreselectedTenant(null);
        setLoadError(res.error);
        setIsLoadingData(false);
        return;
      }
      if (!res.data.tenant) {
        setPreselectedTenant(null);
        setLoadError('Resident could not be found in the active property.');
        setIsLoadingData(false);
        return;
      }
      const activeStay =
        res.data.stays.find((stay) => stay.status === 'active') ?? null;
      setPreselectedTenant({
        id: res.data.tenant.id,
        fullName: res.data.tenant.full_name,
        phoneE164: res.data.tenant.phone_e164,
        status: res.data.tenant.status,
        activeStay,
      });
      setSelectedTenantId(res.data.tenant.id);
      setLoadError(null);
      setIsLoadingData(false);
      return;
    }

    const res = await loadAllocatableTenants();
    if (!res.ok) {
      setAllocatableTenants([]);
      setLoadError(res.error);
      setIsLoadingData(false);
      return;
    }
    setPreselectedTenant(null);
    setAllocatableTenants(res.data);
    setLoadError(null);
    setIsLoadingData(false);
  }, [
    hasAccess,
    activePropertyId,
    canManage,
    hasInvalidRouteParam,
    tenantParam.provided,
    tenantParam.valid,
    tenantParam.value,
    loadTenantSummary,
    loadAllocatableTenants,
  ]);

  useEffect(() => {
    let active = true;
    const run = async () => {
      if (!active) return;
      await loadScreenData();
    };
    void run();
    return () => {
      active = false;
    };
  }, [loadScreenData]);

  useEffect(() => {
    clearActionError();
  }, [clearActionError]);

  const activePropertyIdRef = useRef(activePropertyId);
  useEffect(() => {
    activePropertyIdRef.current = activePropertyId;
    return () => {
      setAllocatedResult(null);
    };
  }, [activePropertyId]);

  const availableBeds = useMemo(() => {
    if (!activePropertyId) {
      return [];
    }
    return buildAvailableBedOptions({
      propertyId: activePropertyId,
      buildings,
      floors,
      rooms,
      beds,
      activeStays,
      occupancyStatus,
    });
  }, [
    activePropertyId,
    buildings,
    floors,
    rooms,
    beds,
    activeStays,
    occupancyStatus,
  ]);

  const selectedBedOption = useMemo(
    () => availableBeds.find((item) => item.bedId === selectedBedId) ?? null,
    [availableBeds, selectedBedId]
  );

  const preselectedBedStatus = useMemo(() => {
    if (
      !bedParam.provided ||
      !bedParam.valid ||
      structureLoadStatus !== 'ready' ||
      occupancyStatus !== 'ready'
    ) {
      return null;
    }
    const availableMatch = availableBeds.find(
      (item) => item.bedId === bedParam.value
    );
    if (availableMatch) {
      return { status: 'available' as const, label: availableMatch.locationLabel };
    }
    const bedRecord = beds.find((item) => item.id === bedParam.value);
    if (!bedRecord) {
      return {
        status: 'invalid' as const,
        reason: 'The requested bed could not be found in this property.',
      };
    }
    const hasStay = activeStays.some((stay) => stay.bedId === bedRecord.id);
    if (hasStay) {
      return {
        status: 'invalid' as const,
        reason: `${bedRecord.bedLabel} is currently occupied by another resident. Select a different vacant bed below.`,
      };
    }
    if (!bedRecord.isActive) {
      return {
        status: 'invalid' as const,
        reason: `${bedRecord.bedLabel} is currently deactivated and cannot accept stays.`,
      };
    }
    return {
      status: 'invalid' as const,
      reason: `${bedRecord.bedLabel} is unavailable because its parent room, floor, or building is inactive.`,
    };
  }, [
    bedParam.provided,
    bedParam.valid,
    bedParam.value,
    structureLoadStatus,
    occupancyStatus,
    availableBeds,
    beds,
    activeStays,
  ]);

  const filteredTenants = useMemo(() => {
    const q = tenantSearch.trim().toLowerCase();
    if (!q) {
      return allocatableTenants;
    }
    return allocatableTenants.filter(
      (item) =>
        item.fullName.toLowerCase().includes(q) ||
        (item.phoneE164 ? item.phoneE164.toLowerCase().includes(q) : false)
    );
  }, [allocatableTenants, tenantSearch]);

  const filteredBeds = useMemo(() => {
    const q = bedSearch.trim().toLowerCase();
    if (!q) {
      return availableBeds;
    }
    return availableBeds.filter((item) =>
      item.locationLabel.toLowerCase().includes(q)
    );
  }, [availableBeds, bedSearch]);

  const selectedTenantSummary = useMemo(() => {
    if (preselectedTenant) {
      return {
        id: preselectedTenant.id,
        fullName: preselectedTenant.fullName,
        phoneE164: preselectedTenant.phoneE164,
        status: preselectedTenant.status,
        hasActiveStay: Boolean(preselectedTenant.activeStay),
      };
    }
    const found = allocatableTenants.find((item) => item.id === selectedTenantId);
    if (!found) {
      return null;
    }
    return {
      id: found.id,
      fullName: found.fullName,
      phoneE164: found.phoneE164,
      status: found.status,
      hasActiveStay: false,
    };
  }, [preselectedTenant, allocatableTenants, selectedTenantId]);

  const handleBack = () => {
    if (router.canGoBack()) {
      router.back();
    } else if (tenantParam.valid) {
      router.replace(buildTenantDetailRoute(tenantParam.value));
    } else {
      router.replace(APP_ROUTES.ROOMS);
    }
  };

  const handleRefreshAll = async () => {
    if (isRefreshingAll) {
      return;
    }
    setIsRefreshingAll(true);
    try {
      await Promise.all([refreshStructure(), loadScreenData()]);
    } finally {
      setIsRefreshingAll(false);
    }
  };

  const handleConfirmAllocation = async () => {
    if (isSubmitting || isMutating || submitGuardRef.current) {
      return;
    }

    setTenantError(undefined);
    setBedError(undefined);
    setDateError(undefined);
    setNotesError(undefined);
    setSubmitError(null);
    setIsAmbiguousError(false);

    if (occupancyStatus !== 'ready') {
      setSubmitError(
        'Bed occupancy status is not verified yet. Refresh occupancy before allocating a bed.'
      );
      return;
    }

    const validation = validateAllocationInput(
      {
        tenantId: selectedTenantId,
        bedId: selectedBedId,
        checkInDate,
        notes,
      },
      {
        tenantStatus: selectedTenantSummary?.status ?? null,
        tenantHasActiveStay: selectedTenantSummary?.hasActiveStay ?? false,
        selectedBedOption,
        bedChecked: true,
      }
    );

    if (!validation.isValid) {
      setTenantError(validation.fieldErrors.tenantId);
      setBedError(validation.fieldErrors.bedId);
      setDateError(validation.fieldErrors.checkInDate);
      setNotesError(validation.fieldErrors.notes);
      setSubmitError(validation.summaryError);
      return;
    }

    if (!selectedBedOption || !selectedTenantSummary) {
      setSubmitError('Select both an eligible resident and an available vacant bed.');
      return;
    }

    submitGuardRef.current = true;
    setIsSubmitting(true);

    try {
      const result = await allocateTenant(
        {
          tenantId: validation.value.tenantId,
          bedId: validation.value.bedId,
          checkInDate: validation.value.checkInDate,
          notes: validation.value.notes,
        },
        {
          tenantStatus: selectedTenantSummary.status,
          tenantHasActiveStay: selectedTenantSummary.hasActiveStay,
          selectedBedOption,
          bedChecked: true,
        }
      );

      if (!result.ok) {
        setSubmitError(result.error);
        setIsAmbiguousError(result.outcome === 'ambiguous');
        if (
          result.category === 'bed_occupied' ||
          result.category === 'tenant_already_active' ||
          result.category === 'inactive_target' ||
          result.category === 'concurrency' ||
          result.outcome === 'ambiguous'
        ) {
          void loadScreenData();
        }
        return;
      }

      if (result.data.propertyId === activePropertyIdRef.current) {
        setAllocatedResult({
          stay: result.data,
          tenantName: selectedTenantSummary.fullName,
          bedOption: selectedBedOption,
          reconciled: Boolean(result.reconciled),
        });
      }
    } finally {
      submitGuardRef.current = false;
      setIsSubmitting(false);
    }
  };

  if (hasInvalidRouteParam) {
    return (
      <ScreenContainer
        header={
          <ScreenHeader
            title="Allocate Bed"
            subtitle="Invalid navigation parameters"
            showBack
            onBackPress={handleBack}
          />
        }>
        <ErrorState
          title="Invalid Allocation Link"
          message="The resident or bed identifier in this link is invalid."
          retryLabel="Go Back"
          onRetry={handleBack}
        />
      </ScreenContainer>
    );
  }

  if (!activeProperty || !permissions.hasPropertyAccess) {
    return (
      <ScreenContainer
        header={
          <ScreenHeader
            title="Allocate Bed"
            subtitle="Verifying access"
            showBack
            onBackPress={handleBack}
          />
        }>
        <LoadingState
          title="Verifying access..."
          description="Confirming your active property permissions."
        />
      </ScreenContainer>
    );
  }

  if (!canManage) {
    return (
      <ScreenContainer
        header={
          <ScreenHeader
            title="Allocate Bed"
            subtitle={activeProperty.name}
            showBack
            onBackPress={handleBack}
          />
        }>
        <EmptyState
          icon="lock"
          title="Read-Only Access"
          description="Only active owners and wardens of an active property can allocate beds to residents."
          actionLabel="Go Back"
          onActionPress={handleBack}
        />
      </ScreenContainer>
    );
  }

  const normalizedNotesPreview = normalizeStayNotes(notes);
  const isTenantBlocked =
    Boolean(preselectedTenant?.status === 'archived') ||
    Boolean(preselectedTenant?.activeStay);
  const canSubmit =
    !isSubmitting &&
    !isMutating &&
    !isTenantBlocked &&
    occupancyStatus === 'ready' &&
    Boolean(selectedTenantSummary) &&
    Boolean(selectedBedOption);

  const visibleAllocatedResult = resolveStayResultForActiveProperty(
    allocatedResult,
    allocatedResult?.stay.propertyId,
    activePropertyId
  );

  return (
    <ScreenContainer
      refreshControl={
        <RefreshControl
          refreshing={isRefreshingAll || isStructureRefreshing}
          onRefresh={() => {
            void handleRefreshAll();
          }}
          tintColor={colors.primary}
          colors={[colors.primary]}
        />
      }
      header={
        <ScreenHeader
          title="Allocate Bed"
          subtitle={`${activeProperty.name} · Assign resident to vacant bed`}
          showBack
          onBackPress={handleBack}
        />
      }>
      {visibleAllocatedResult ? (
        <SurfaceCard
          style={{
            ...styles.successCard,
            borderColor: colors.successBorder,
          }}>
          <View
            style={[
              styles.successIconCircle,
              { backgroundColor: colors.successSurface },
            ]}>
            <AppIcon name="check" size="lg" color={colors.success} />
          </View>
          <AppText variant="heading" color="textPrimary" align="center">
            {visibleAllocatedResult.reconciled
              ? 'Bed Allocation Confirmed'
              : 'Bed Allocated Successfully'}
          </AppText>
          <AppText variant="body" color="textSecondary" align="center">
            {visibleAllocatedResult.tenantName} is now checked in to{' '}
            {visibleAllocatedResult.bedOption.locationLabel}.
          </AppText>

          <View
            style={[
              styles.summaryBox,
              {
                backgroundColor: colors.surfaceSubtle,
                borderColor: colors.border,
              },
            ]}>
            <AppText variant="caption" color="textSecondary">
              Resident: {visibleAllocatedResult.tenantName}
            </AppText>
            <AppText variant="caption" color="textSecondary">
              Bed: {visibleAllocatedResult.bedOption.locationLabel}
            </AppText>
            <AppText variant="caption" color="textSecondary">
              Check-in Date:{' '}
              {formatIsoDateToIndian(visibleAllocatedResult.stay.checkInDate)}
            </AppText>
            {visibleAllocatedResult.stay.notes ? (
              <AppText variant="caption" color="textSecondary">
                Notes: {visibleAllocatedResult.stay.notes}
              </AppText>
            ) : null}
          </View>

          <View style={styles.successActions}>
            <AppButton
              label="View Tenant Profile"
              variant="primary"
              fullWidth
              onPress={() =>
                router.replace(
                  buildTenantDetailRoute(visibleAllocatedResult.stay.tenantId)
                )
              }
            />
            <AppButton
              label={`View Room ${visibleAllocatedResult.bedOption.roomLabel}`}
              variant="outline"
              fullWidth
              onPress={() =>
                router.replace(
                  buildRoomRoute(visibleAllocatedResult.bedOption.roomId)
                )
              }
            />
          </View>
        </SurfaceCard>
      ) : isLoadingData || structureLoadStatus === 'loading' ? (
        <LoadingState
          title="Preparing allocation..."
          description="Loading active residents and vacant beds in this property."
        />
      ) : loadError ? (
        <ErrorState
          title="Could Not Load Allocation Data"
          message={loadError}
          onRetry={() => {
            void handleRefreshAll();
          }}
        />
      ) : (
        <>
          <OccupancyStatusBanner
            occupancyStatus={occupancyStatus}
            occupancyError={occupancyError}
            isRetrying={isStructureRefreshing || isRefreshingAll}
            onRetry={() => {
              void handleRefreshAll();
            }}
          />

          {submitError ? (
            <SurfaceCard
              style={{
                ...styles.alertCard,
                backgroundColor: isAmbiguousError
                  ? colors.warningSurface
                  : colors.errorSurface,
                borderColor: isAmbiguousError
                  ? colors.warningBorder
                  : colors.errorBorder,
              }}>
              <View style={styles.alertRow}>
                <AppIcon
                  name={isAmbiguousError ? 'warning' : 'error'}
                  size="sm"
                  color={isAmbiguousError ? colors.warning : colors.error}
                />
                <AppText
                  variant="body"
                  color={isAmbiguousError ? 'warning' : 'error'}
                  style={styles.flexText}>
                  {submitError}
                </AppText>
              </View>
              <AppButton
                label="Refresh Status"
                size="sm"
                variant="outline"
                leadingIcon="refresh"
                onPress={() => {
                  void handleRefreshAll();
                }}
              />
            </SurfaceCard>
          ) : null}

          <View style={styles.sectionBlock}>
            <SectionHeader
              title="1. Resident"
              subtitle={
                preselectedTenant
                  ? 'Selected from tenant profile'
                  : 'Choose an active resident without an active stay'
              }
            />

            {preselectedTenant ? (
              <SurfaceCard style={styles.selectedCard}>
                <View style={styles.itemHeader}>
                  <View style={styles.flexText}>
                    <AppText variant="subheading" color="textPrimary">
                      {preselectedTenant.fullName}
                    </AppText>
                    <AppText variant="caption" color="textSecondary">
                      {preselectedTenant.phoneE164
                        ? formatIndianPhoneDisplay(preselectedTenant.phoneE164)
                        : 'No primary mobile number'}
                    </AppText>
                  </View>
                  <StatusBadge
                    label={
                      preselectedTenant.status === 'archived'
                        ? 'Archived'
                        : preselectedTenant.activeStay
                          ? 'Has Active Stay'
                          : 'Eligible'
                    }
                    tone={
                      preselectedTenant.status === 'archived'
                        ? 'neutral'
                        : preselectedTenant.activeStay
                          ? 'warning'
                          : 'success'
                    }
                  />
                </View>

                {preselectedTenant.status === 'archived' ? (
                  <View style={styles.blockedBox}>
                    <AppText variant="caption" color="error">
                      Archived residents cannot be allocated a bed. Reactivate this resident profile first.
                    </AppText>
                    <AppButton
                      label="View Tenant Profile"
                      size="sm"
                      variant="outline"
                      onPress={() =>
                        router.replace(
                          buildTenantDetailRoute(preselectedTenant.id)
                        )
                      }
                    />
                  </View>
                ) : preselectedTenant.activeStay ? (
                  <View style={styles.blockedBox}>
                    <AppText variant="caption" color="warning">
                      This resident already has an active stay. Use Bed Transfer to move them to another vacant bed.
                    </AppText>
                    <View style={styles.inlineActions}>
                      <AppButton
                        label="Transfer Bed"
                        size="sm"
                        variant="primary"
                        onPress={() =>
                          router.replace(
                            buildTransferStayRoute(
                              preselectedTenant.activeStay!.id
                            )
                          )
                        }
                        style={styles.flexBtn}
                      />
                      <AppButton
                        label="Tenant Profile"
                        size="sm"
                        variant="outline"
                        onPress={() =>
                          router.replace(
                            buildTenantDetailRoute(preselectedTenant.id)
                          )
                        }
                        style={styles.flexBtn}
                      />
                    </View>
                  </View>
                ) : null}
              </SurfaceCard>
            ) : allocatableTenants.length === 0 ? (
              <EmptyState
                icon="tenants"
                title="No Unallocated Residents"
                description="All active residents currently have a bed, or no active resident records exist in this property yet."
                actionLabel="Go to Tenants"
                onActionPress={() => router.replace(APP_ROUTES.TENANTS)}
              />
            ) : (
              <SurfaceCard style={styles.pickerCard}>
                <AppInput
                  label="Filter Residents"
                  placeholder="Search by name or mobile number"
                  value={tenantSearch}
                  onChangeText={setTenantSearch}
                  autoCapitalize="none"
                  autoCorrect={false}
                  errorText={tenantError}
                />
                {filteredTenants.length === 0 ? (
                  <AppText variant="caption" color="textSecondary">
                    No unallocated active residents match your filter.
                  </AppText>
                ) : (
                  <View style={styles.optionList}>
                    {filteredTenants.map((tenant) => {
                      const isSelected = selectedTenantId === tenant.id;
                      return (
                        <Pressable
                          key={tenant.id}
                          accessibilityRole="button"
                          onPress={() => {
                            setSelectedTenantId(tenant.id);
                            if (tenantError) setTenantError(undefined);
                            if (submitError) setSubmitError(null);
                          }}
                          style={[
                            styles.optionRow,
                            {
                              backgroundColor: isSelected
                                ? colors.primarySurface
                                : colors.surfaceSubtle,
                              borderColor: isSelected
                                ? colors.primary
                                : colors.border,
                            },
                          ]}>
                          <View style={styles.flexText}>
                            <AppText variant="bodyMedium" color="textPrimary">
                              {tenant.fullName}
                            </AppText>
                            <AppText variant="caption" color="textSecondary">
                              {tenant.phoneE164
                                ? formatIndianPhoneDisplay(tenant.phoneE164)
                                : 'No primary mobile'}
                            </AppText>
                          </View>
                          {isSelected ? (
                            <AppIcon
                              name="check"
                              size="sm"
                              color={colors.primary}
                            />
                          ) : null}
                        </Pressable>
                      );
                    })}
                  </View>
                )}
              </SurfaceCard>
            )}
          </View>

          {!isTenantBlocked ? (
            <>
              <View style={styles.sectionBlock}>
                <SectionHeader
                  title="2. Vacant Bed"
                  subtitle={
                    occupancyStatus === 'ready'
                      ? `${availableBeds.length} vacant bed${availableBeds.length === 1 ? '' : 's'} available`
                      : 'Waiting for occupancy verification'
                  }
                />

                {preselectedBedStatus?.status === 'invalid' ? (
                  <SurfaceCard
                    style={{
                      ...styles.alertCard,
                      backgroundColor: colors.warningSurface,
                      borderColor: colors.warningBorder,
                    }}>
                    <View style={styles.alertRow}>
                      <AppIcon name="warning" size="sm" color={colors.warning} />
                      <AppText
                        variant="caption"
                        color="warning"
                        style={styles.flexText}>
                        {preselectedBedStatus.reason}
                      </AppText>
                    </View>
                  </SurfaceCard>
                ) : null}

                {occupancyStatus !== 'ready' ? null : availableBeds.length === 0 ? (
                  <EmptyState
                    icon="bed"
                    title="No Vacant Beds Available"
                    description="All active beds in this property are currently occupied or inactive. Free up a bed or add a new bed first."
                    actionLabel="View Rooms"
                    onActionPress={() => router.replace(APP_ROUTES.ROOMS)}
                  />
                ) : (
                  <SurfaceCard style={styles.pickerCard}>
                    <AppInput
                      label="Filter Vacant Beds"
                      placeholder="Search by building, floor, room, or bed"
                      value={bedSearch}
                      onChangeText={setBedSearch}
                      autoCapitalize="none"
                      autoCorrect={false}
                      errorText={bedError}
                    />
                    {filteredBeds.length === 0 ? (
                      <AppText variant="caption" color="textSecondary">
                        No vacant beds match your search filter.
                      </AppText>
                    ) : (
                      <View style={styles.optionList}>
                        {filteredBeds.map((bed) => {
                          const isSelected = selectedBedId === bed.bedId;
                          return (
                            <Pressable
                              key={bed.bedId}
                              accessibilityRole="button"
                              onPress={() => {
                                setSelectedBedId(bed.bedId);
                                if (bedError) setBedError(undefined);
                                if (submitError) setSubmitError(null);
                              }}
                              style={[
                                styles.optionRow,
                                {
                                  backgroundColor: isSelected
                                    ? colors.primarySurface
                                    : colors.surfaceSubtle,
                                  borderColor: isSelected
                                    ? colors.primary
                                    : colors.border,
                                },
                              ]}>
                              <View style={styles.flexText}>
                                <AppText
                                  variant="bodyMedium"
                                  color="textPrimary">
                                  Room {bed.roomLabel} · {bed.bedLabel}
                                </AppText>
                                <AppText
                                  variant="caption"
                                  color="textSecondary">
                                  {bed.buildingName} · {bed.floorLabel}
                                </AppText>
                              </View>
                              {isSelected ? (
                                <AppIcon
                                  name="check"
                                  size="sm"
                                  color={colors.primary}
                                />
                              ) : (
                                <StatusBadge label="Vacant" tone="success" />
                              )}
                            </Pressable>
                          );
                        })}
                      </View>
                    )}
                  </SurfaceCard>
                )}
              </View>

              <View style={styles.sectionBlock}>
                <SectionHeader
                  title="3. Check-In Details"
                  subtitle="Record the official check-in date and optional stay notes"
                />

                <SurfaceCard style={styles.pickerCard}>
                  <StayDateField
                    label="Check-in Date (IST)"
                    value={checkInDate}
                    onChangeText={(next) => {
                      setCheckInDate(next);
                      if (dateError) setDateError(undefined);
                      if (submitError) setSubmitError(null);
                    }}
                    editable={!isSubmitting && !isMutating}
                    errorText={dateError}
                  />

                  <AppInput
                    label="Stay Notes (Optional)"
                    value={notes}
                    onChangeText={(next) => {
                      setNotes(next);
                      if (notesError) setNotesError(undefined);
                      if (submitError) setSubmitError(null);
                    }}
                    editable={!isSubmitting && !isMutating}
                    placeholder="Optional allocation or room handover notes"
                    multiline
                    numberOfLines={3}
                    maxLength={STAY_NOTES_MAX_LENGTH}
                    errorText={notesError}
                    helperText="Blank notes are stored cleanly as empty."
                  />
                </SurfaceCard>
              </View>

              <View style={styles.sectionBlock}>
                <SectionHeader
                  title="4. Review & Confirm"
                  subtitle="Double-check the resident and bed assignment before saving"
                />

                <SurfaceCard style={styles.pickerCard}>
                  <View style={styles.reviewRow}>
                    <AppText variant="caption" color="textSecondary">
                      Resident
                    </AppText>
                    <AppText variant="bodyMedium" color="textPrimary">
                      {selectedTenantSummary
                        ? selectedTenantSummary.fullName
                        : 'Not selected'}
                    </AppText>
                  </View>
                  <View style={styles.reviewRow}>
                    <AppText variant="caption" color="textSecondary">
                      Assigned Bed
                    </AppText>
                    <AppText variant="bodyMedium" color="textPrimary">
                      {selectedBedOption
                        ? selectedBedOption.locationLabel
                        : 'Not selected'}
                    </AppText>
                  </View>
                  <View style={styles.reviewRow}>
                    <AppText variant="caption" color="textSecondary">
                      Check-in Date
                    </AppText>
                    <AppText variant="bodyMedium" color="textPrimary">
                      {checkInDate.trim()
                        ? formatIsoDateToIndian(checkInDate.trim())
                        : 'Not entered'}
                    </AppText>
                  </View>
                  <View style={styles.reviewRow}>
                    <AppText variant="caption" color="textSecondary">
                      Stay Notes
                    </AppText>
                    <AppText variant="body" color="textSecondary">
                      {normalizedNotesPreview.ok && normalizedNotesPreview.notes
                        ? normalizedNotesPreview.notes
                        : 'None'}
                    </AppText>
                  </View>

                  <AppButton
                    label="Confirm Bed Allocation"
                    variant="primary"
                    fullWidth
                    loading={isSubmitting || isMutating}
                    disabled={!canSubmit}
                    onPress={() => {
                      void handleConfirmAllocation();
                    }}
                  />
                </SurfaceCard>
              </View>
            </>
          ) : null}
        </>
      )}
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  sectionBlock: {
    gap: Spacing.sm,
  },
  selectedCard: {
    gap: Spacing.md,
  },
  pickerCard: {
    gap: Spacing.md,
  },
  itemHeader: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  flexText: {
    flex: 1,
    minWidth: 160,
    gap: Spacing.xxs,
  },
  blockedBox: {
    gap: Spacing.sm,
    paddingTop: Spacing.xs,
  },
  inlineActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.sm,
  },
  flexBtn: {
    flexGrow: 1,
    minWidth: 120,
  },
  optionList: {
    gap: Spacing.sm,
  },
  optionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: Spacing.md,
    borderRadius: Radii.md,
    borderWidth: LayoutConstants.borderWidth,
    gap: Spacing.sm,
  },
  reviewRow: {
    gap: Spacing.xxs,
  },
  alertCard: {
    gap: Spacing.sm,
  },
  alertRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.sm,
  },
  successCard: {
    alignItems: 'center',
    gap: Spacing.md,
    paddingVertical: Spacing.xl,
  },
  successIconCircle: {
    width: 60,
    height: 60,
    borderRadius: Radii.full,
    justifyContent: 'center',
    alignItems: 'center',
  },
  summaryBox: {
    width: '100%',
    padding: Spacing.md,
    borderRadius: Radii.md,
    borderWidth: LayoutConstants.borderWidth,
    gap: Spacing.xs,
  },
  successActions: {
    width: '100%',
    gap: Spacing.sm,
    marginTop: Spacing.xs,
  },
});
