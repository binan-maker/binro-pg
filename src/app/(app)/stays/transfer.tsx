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
import { compareIsoDates, isValidIsoDate } from '@/features/rent/dates';
import {
  type AvailableBedOption,
  STAY_NOTES_MAX_LENGTH,
  StayDateField,
  type StayFinancialPrecheck,
  type StayRecord,
  buildAvailableBedOptions,
  getTodayIndianIsoDate,
  normalizeRouteUuidParam,
  normalizeStayNotes,
  resolvePostTransferAgreementGuidance,
  resolveStayResultForActiveProperty,
  useStays,
  validateTransferInput,
} from '@/features/stays';
import { OccupancyStatusBanner, useStructure } from '@/features/structure';
import { useTheme } from '@/hooks/use-theme';
import {
  APP_ROUTES,
  buildRoomRoute,
  buildTenantDetailRoute,
} from '@/types/navigation';
import { formatIsoDateToIndian } from '@/utils/format';

export default function TransferStayScreen() {
  const { colors } = useTheme();
  const params = useLocalSearchParams<{ stayId?: string | string[] }>();
  const stayParam = normalizeRouteUuidParam(params.stayId);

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
    loadAuthoritativeStay,
    loadStayFinancialPrecheck,
    transferTenant,
    clearActionError,
  } = useStays();

  const submitGuardRef = useRef(false);

  const [isLoadingStay, setIsLoadingStay] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [currentStay, setCurrentStay] = useState<StayRecord | null>(null);
  const [tenantName, setTenantName] = useState('Resident');
  const [precheck, setPrecheck] = useState<StayFinancialPrecheck | null>(null);

  const [targetBedId, setTargetBedId] = useState('');
  const [bedSearch, setBedSearch] = useState('');
  const [transferDate, setTransferDate] = useState(() =>
    getTodayIndianIsoDate()
  );
  const [notes, setNotes] = useState('');

  const [bedError, setBedError] = useState<string | undefined>(undefined);
  const [dateError, setDateError] = useState<string | undefined>(undefined);
  const [notesError, setNotesError] = useState<string | undefined>(undefined);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isAmbiguousError, setIsAmbiguousError] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isRefreshingAll, setIsRefreshingAll] = useState(false);

  const [transferredResult, setTransferredResult] = useState<{
    newStay: StayRecord;
    previousLocation: string;
    targetBedOption: AvailableBedOption;
    reconciled: boolean;
  } | null>(null);
  const [newStayPrecheck, setNewStayPrecheck] =
    useState<StayFinancialPrecheck | null>(null);

  const activePropertyId = activeProperty?.id ?? null;
  const hasAccess = Boolean(activeProperty && permissions.hasPropertyAccess);
  const canManage = permissions.canManageTenants;

  const loadStayData = useCallback(async () => {
    if (!hasAccess || !activePropertyId || !canManage || !stayParam.valid) {
      await Promise.resolve();
      setIsLoadingStay(false);
      return;
    }

    const [stayRes, precheckRes] = await Promise.all([
      loadAuthoritativeStay(stayParam.value),
      loadStayFinancialPrecheck(stayParam.value),
    ]);

    setPrecheck(precheckRes);

    if (!stayRes.ok) {
      setCurrentStay(null);
      setLoadError(stayRes.error);
      setIsLoadingStay(false);
      return;
    }

    setCurrentStay(stayRes.data.stay);
    setTenantName(stayRes.data.tenant?.full_name ?? 'Resident');
    setLoadError(null);
    setIsLoadingStay(false);
  }, [
    hasAccess,
    activePropertyId,
    canManage,
    stayParam.valid,
    stayParam.value,
    loadAuthoritativeStay,
    loadStayFinancialPrecheck,
  ]);

  useEffect(() => {
    let active = true;
    const run = async () => {
      if (!active) return;
      await loadStayData();
    };
    void run();
    return () => {
      active = false;
    };
  }, [loadStayData]);

  useEffect(() => {
    clearActionError();
  }, [clearActionError]);

  const activePropertyIdRef = useRef(activePropertyId);
  useEffect(() => {
    activePropertyIdRef.current = activePropertyId;
    return () => {
      setNewStayPrecheck(null);
    };
  }, [activePropertyId]);

  useEffect(() => {
    return () => {
      setTransferredResult(null);
    };
  }, [activePropertyId]);

  const checkNewStayAgreementStatus = useCallback(
    async (newStayId: string, propertyId: string) => {
      setNewStayPrecheck(null);
      const checked = await loadStayFinancialPrecheck(newStayId);
      if (activePropertyIdRef.current === propertyId) {
        setNewStayPrecheck(checked);
      }
    },
    [loadStayFinancialPrecheck]
  );

  const currentBedLocationLabel = useMemo(() => {
    if (!currentStay) {
      return 'Current Bed';
    }
    const bed = beds.find((item) => item.id === currentStay.bedId);
    if (!bed) {
      return 'Current Assigned Bed';
    }
    const room = rooms.find((item) => item.id === bed.roomId);
    const floor = room ? floors.find((item) => item.id === room.floorId) : null;
    const building = floor
      ? buildings.find((item) => item.id === floor.buildingId)
      : null;

    return [
      building?.name,
      floor?.floorLabel,
      room ? `Room ${room.roomLabel}` : null,
      bed.bedLabel,
    ]
      .filter(Boolean)
      .join(' · ');
  }, [currentStay, beds, rooms, floors, buildings]);

  const availableTargetBeds = useMemo(() => {
    if (!activePropertyId || !currentStay) {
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
      excludeBedId: currentStay.bedId,
    });
  }, [
    activePropertyId,
    currentStay,
    buildings,
    floors,
    rooms,
    beds,
    activeStays,
    occupancyStatus,
  ]);

  const selectedTargetBed = useMemo(
    () =>
      availableTargetBeds.find((item) => item.bedId === targetBedId) ?? null,
    [availableTargetBeds, targetBedId]
  );

  const filteredTargetBeds = useMemo(() => {
    const q = bedSearch.trim().toLowerCase();
    if (!q) {
      return availableTargetBeds;
    }
    return availableTargetBeds.filter((item) =>
      item.locationLabel.toLowerCase().includes(q)
    );
  }, [availableTargetBeds, bedSearch]);

  const agreementConflict = useMemo(() => {
    if (
      !precheck ||
      precheck.status !== 'ready' ||
      !isValidIsoDate(transferDate.trim())
    ) {
      return null;
    }
    return (
      precheck.agreements.find(
        (agr) => compareIsoDates(transferDate.trim(), agr.startDate) < 0
      ) ?? null
    );
  }, [precheck, transferDate]);

  const handleBack = () => {
    if (router.canGoBack()) {
      router.back();
    } else if (currentStay) {
      router.replace(buildTenantDetailRoute(currentStay.tenantId));
    } else {
      router.replace(APP_ROUTES.TENANTS);
    }
  };

  const handleRefreshAll = async () => {
    if (isRefreshingAll) {
      return;
    }
    setIsRefreshingAll(true);
    try {
      await Promise.all([refreshStructure(), loadStayData()]);
    } finally {
      setIsRefreshingAll(false);
    }
  };

  const handleConfirmTransfer = async () => {
    if (isSubmitting || isMutating || submitGuardRef.current || !currentStay) {
      return;
    }

    setBedError(undefined);
    setDateError(undefined);
    setNotesError(undefined);
    setSubmitError(null);
    setIsAmbiguousError(false);

    if (occupancyStatus !== 'ready') {
      setSubmitError(
        'Bed occupancy status is not verified yet. Refresh occupancy before transferring.'
      );
      return;
    }

    const validation = validateTransferInput(
      {
        stayId: currentStay.id,
        targetBedId,
        transferDate,
        notes,
      },
      currentStay,
      {
        selectedBedOption: selectedTargetBed,
        bedChecked: true,
      }
    );

    if (!validation.isValid) {
      setBedError(validation.fieldErrors.targetBedId);
      setDateError(validation.fieldErrors.transferDate);
      setNotesError(validation.fieldErrors.notes);
      setSubmitError(validation.summaryError);
      return;
    }

    if (!selectedTargetBed) {
      setSubmitError('Select a vacant target bed in this property.');
      return;
    }

    submitGuardRef.current = true;
    setIsSubmitting(true);

    try {
      const result = await transferTenant(
        {
          stayId: validation.value.stayId,
          targetBedId: validation.value.targetBedId,
          transferDate: validation.value.transferDate,
          notes: validation.value.notes,
        },
        currentStay,
        {
          selectedBedOption: selectedTargetBed,
          bedChecked: true,
        }
      );

      if (!result.ok) {
        setSubmitError(result.error);
        setIsAmbiguousError(result.outcome === 'ambiguous');
        if (
          result.category === 'bed_occupied' ||
          result.category === 'stale_stay' ||
          result.category === 'inactive_target' ||
          result.category === 'concurrency' ||
          result.outcome === 'ambiguous'
        ) {
          void handleRefreshAll();
        }
        return;
      }

      if (result.data.propertyId === activePropertyIdRef.current) {
        setTransferredResult({
          newStay: result.data,
          previousLocation: currentBedLocationLabel,
          targetBedOption: selectedTargetBed,
          reconciled: Boolean(result.reconciled),
        });
        void checkNewStayAgreementStatus(
          result.data.id,
          result.data.propertyId
        );
      }
    } finally {
      submitGuardRef.current = false;
      setIsSubmitting(false);
    }
  };

  if (!stayParam.provided || !stayParam.valid) {
    return (
      <ScreenContainer
        header={
          <ScreenHeader
            title="Transfer Bed"
            subtitle="Invalid navigation parameters"
            showBack
            onBackPress={handleBack}
          />
        }>
        <ErrorState
          title="Invalid Transfer Link"
          message="A valid active stay identifier is required to transfer a resident to another bed."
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
            title="Transfer Bed"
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
            title="Transfer Bed"
            subtitle={activeProperty.name}
            showBack
            onBackPress={handleBack}
          />
        }>
        <EmptyState
          icon="lock"
          title="Read-Only Access"
          description="Only active owners and wardens of an active property can transfer residents between beds."
          actionLabel="Go Back"
          onActionPress={handleBack}
        />
      </ScreenContainer>
    );
  }

  const normalizedNotesPreview = normalizeStayNotes(notes);
  const canSubmit =
    !isSubmitting &&
    !isMutating &&
    occupancyStatus === 'ready' &&
    Boolean(currentStay && currentStay.status === 'active') &&
    Boolean(selectedTargetBed);

  const visibleTransferredResult = resolveStayResultForActiveProperty(
    transferredResult,
    transferredResult?.newStay.propertyId,
    activePropertyId
  );

  const postTransferGuidance = visibleTransferredResult
    ? resolvePostTransferAgreementGuidance({
        newStay: visibleTransferredResult.newStay,
        precheck: newStayPrecheck,
        canManageRentAgreements: permissions.canManageRentAgreements,
      })
    : null;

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
          title="Transfer Bed"
          subtitle={`${activeProperty.name} · Move resident to a vacant bed`}
          showBack
          onBackPress={handleBack}
        />
      }>
      {visibleTransferredResult ? (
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
            {visibleTransferredResult.reconciled
              ? 'Bed Transfer Confirmed'
              : 'Bed Transfer Complete'}
          </AppText>
          <AppText variant="body" color="textSecondary" align="center">
            {tenantName} has been moved from{' '}
            {visibleTransferredResult.previousLocation} to{' '}
            {visibleTransferredResult.targetBedOption.locationLabel}.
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
              Resident: {tenantName}
            </AppText>
            <AppText variant="caption" color="textSecondary">
              Previous Bed: {visibleTransferredResult.previousLocation}
            </AppText>
            <AppText variant="caption" color="textSecondary">
              New Bed: {visibleTransferredResult.targetBedOption.locationLabel}
            </AppText>
            <AppText variant="caption" color="textSecondary">
              Transfer / New Check-in Date:{' '}
              {formatIsoDateToIndian(
                visibleTransferredResult.newStay.checkInDate
              )}
            </AppText>
            <AppText variant="caption" color="textSecondary">
              New Stay Reference: {visibleTransferredResult.newStay.id}
            </AppText>
          </View>

          {postTransferGuidance ? (
            <View
              style={[
                styles.guidanceBox,
                {
                  backgroundColor:
                    postTransferGuidance.status === 'already_linked'
                      ? colors.successSurface
                      : postTransferGuidance.status === 'unavailable'
                        ? colors.warningSurface
                        : colors.infoSurface,
                  borderColor:
                    postTransferGuidance.status === 'already_linked'
                      ? colors.successBorder
                      : postTransferGuidance.status === 'unavailable'
                        ? colors.warningBorder
                        : colors.infoBorder,
                },
              ]}>
              <View style={styles.itemHeader}>
                <AppText variant="label" color="textPrimary" style={styles.flexText}>
                  {postTransferGuidance.title}
                </AppText>
                <StatusBadge
                  label={postTransferGuidance.badgeLabel}
                  tone={
                    postTransferGuidance.status === 'already_linked'
                      ? 'success'
                      : postTransferGuidance.status === 'unavailable'
                        ? 'warning'
                        : 'info'
                  }
                />
              </View>
              <AppText variant="caption" color="textSecondary">
                {postTransferGuidance.description}
              </AppText>
            </View>
          ) : null}

          <View style={styles.successActions}>
            {postTransferGuidance?.canShowCreateAgreementCta ? (
              <AppButton
                label="Set Up Rent Agreement"
                variant="primary"
                leadingIcon="add"
                fullWidth
                onPress={() =>
                  router.replace(
                    buildTenantDetailRoute(
                      visibleTransferredResult.newStay.tenantId,
                      {
                        openAgreementSetupForStayId:
                          visibleTransferredResult.newStay.id,
                      }
                    )
                  )
                }
              />
            ) : null}
            {postTransferGuidance?.status === 'unavailable' ? (
              <AppButton
                label="Retry Agreement Check"
                variant="outline"
                leadingIcon="refresh"
                fullWidth
                onPress={() => {
                  void checkNewStayAgreementStatus(
                    visibleTransferredResult.newStay.id,
                    visibleTransferredResult.newStay.propertyId
                  );
                }}
              />
            ) : null}
            <AppButton
              label={
                postTransferGuidance?.canShowCreateAgreementCta
                  ? 'Skip for Now · View Tenant Profile'
                  : 'View Tenant Profile'
              }
              variant={
                postTransferGuidance?.canShowCreateAgreementCta
                  ? 'outline'
                  : 'primary'
              }
              fullWidth
              onPress={() =>
                router.replace(
                  buildTenantDetailRoute(
                    visibleTransferredResult.newStay.tenantId
                  )
                )
              }
            />
            <AppButton
              label={`View Room ${visibleTransferredResult.targetBedOption.roomLabel}`}
              variant="outline"
              fullWidth
              onPress={() =>
                router.replace(
                  buildRoomRoute(
                    visibleTransferredResult.targetBedOption.roomId
                  )
                )
              }
            />
          </View>
        </SurfaceCard>
      ) : isLoadingStay || structureLoadStatus === 'loading' ? (
        <LoadingState
          title="Preparing bed transfer..."
          description="Loading current stay details and vacant target beds."
        />
      ) : loadError || !currentStay ? (
        <ErrorState
          title="Could Not Load Stay"
          message={
            loadError || 'Active stay details could not be loaded right now.'
          }
          onRetry={() => {
            void handleRefreshAll();
          }}
        />
      ) : currentStay.status !== 'active' ? (
        <EmptyState
          icon="info"
          title="Stay Already Closed"
          description={`Only active stays can be transferred to another bed. This stay is already marked as ${currentStay.status}.`}
          actionLabel="View Tenant Profile"
          onActionPress={() =>
            router.replace(buildTenantDetailRoute(currentStay.tenantId))
          }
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
                label="Refresh Stay & Beds"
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
              title="1. Current Active Stay"
              subtitle="Only single-tenant transfers to a vacant bed are supported"
            />
            <SurfaceCard style={styles.pickerCard}>
              <View style={styles.itemHeader}>
                <View style={styles.flexText}>
                  <AppText variant="subheading" color="textPrimary">
                    {tenantName}
                  </AppText>
                  <AppText variant="caption" color="textSecondary">
                    {currentBedLocationLabel}
                  </AppText>
                </View>
                <StatusBadge label="Active Stay" tone="success" />
              </View>
              <AppText variant="caption" color="textSecondary">
                Check-in Date: {formatIsoDateToIndian(currentStay.checkInDate)}
              </AppText>
            </SurfaceCard>
          </View>

          <View style={styles.sectionBlock}>
            <SectionHeader
              title="2. Select Vacant Target Bed"
              subtitle={
                occupancyStatus === 'ready'
                  ? `${availableTargetBeds.length} other vacant bed${availableTargetBeds.length === 1 ? '' : 's'} available`
                  : 'Waiting for occupancy verification'
              }
            />

            {occupancyStatus !== 'ready' ? null : availableTargetBeds.length === 0 ? (
              <EmptyState
                icon="bed"
                title="No Vacant Target Beds"
                description="There are no other active vacant beds available in this property right now."
                actionLabel="View Rooms"
                onActionPress={() => router.replace(APP_ROUTES.ROOMS)}
              />
            ) : (
              <SurfaceCard style={styles.pickerCard}>
                <AppInput
                  label="Filter Target Beds"
                  placeholder="Search by building, floor, room, or bed"
                  value={bedSearch}
                  onChangeText={setBedSearch}
                  autoCapitalize="none"
                  autoCorrect={false}
                  errorText={bedError}
                />

                {filteredTargetBeds.length === 0 ? (
                  <AppText variant="caption" color="textSecondary">
                    No vacant beds match your search filter.
                  </AppText>
                ) : (
                  <View style={styles.optionList}>
                    {filteredTargetBeds.map((bed) => {
                      const isSelected = targetBedId === bed.bedId;
                      return (
                        <Pressable
                          key={bed.bedId}
                          accessibilityRole="button"
                          onPress={() => {
                            setTargetBedId(bed.bedId);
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
                            <AppText variant="bodyMedium" color="textPrimary">
                              Room {bed.roomLabel} · {bed.bedLabel}
                            </AppText>
                            <AppText variant="caption" color="textSecondary">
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
              title="3. Transfer Date & Notes"
              subtitle="Transfer date cannot be before check-in or in the future (IST)"
            />

            <SurfaceCard style={styles.pickerCard}>
              <StayDateField
                label="Transfer Date (IST)"
                value={transferDate}
                onChangeText={(next) => {
                  setTransferDate(next);
                  if (dateError) setDateError(undefined);
                  if (submitError) setSubmitError(null);
                }}
                editable={!isSubmitting && !isMutating}
                errorText={dateError}
                helperText={`On or after ${formatIsoDateToIndian(currentStay.checkInDate)}`}
              />

              <AppInput
                label="Transfer Notes (Optional)"
                value={notes}
                onChangeText={(next) => {
                  setNotes(next);
                  if (notesError) setNotesError(undefined);
                  if (submitError) setSubmitError(null);
                }}
                editable={!isSubmitting && !isMutating}
                placeholder="Optional reason for room or bed change"
                multiline
                numberOfLines={3}
                maxLength={STAY_NOTES_MAX_LENGTH}
                errorText={notesError}
                helperText="Blank notes are stored cleanly as empty on the new stay."
              />
            </SurfaceCard>
          </View>

          <SurfaceCard
            style={{
              ...styles.alertCard,
              backgroundColor: colors.warningSurface,
              borderColor: colors.warningBorder,
            }}>
            <View style={styles.alertRow}>
              <AppIcon name="warning" size="sm" color={colors.warning} />
              <View style={styles.flexText}>
                <AppText variant="label" color="warning">
                  Transfer Lifecycle & Financial Consequences
                </AppText>
                <AppText variant="caption" color="textSecondary">
                  • Atomically closes the current stay as transferred and opens a new linked active stay in the selected vacant bed.
                </AppText>
                <AppText variant="caption" color="textSecondary">
                  • Does not swap beds with another occupied resident.
                </AppText>
                <AppText variant="caption" color="textSecondary">
                  • Linked rent agreement and deposit records follow the database transfer lifecycle rules without automatic cash settlement.
                </AppText>
                {precheck?.status === 'ready' && precheck.agreements.length > 0 ? (
                  <AppText variant="caption" color="textSecondary">
                    • {precheck.agreements.length} active/draft rent agreement(s) linked to this stay.
                  </AppText>
                ) : null}
              </View>
            </View>
          </SurfaceCard>

          {agreementConflict ? (
            <SurfaceCard
              style={{
                ...styles.alertCard,
                backgroundColor: colors.errorSurface,
                borderColor: colors.errorBorder,
              }}>
              <View style={styles.alertRow}>
                <AppIcon name="error" size="sm" color={colors.error} />
                <AppText variant="caption" color="error" style={styles.flexText}>
                  Transfer date ({formatIsoDateToIndian(transferDate.trim())}) precedes the linked rent agreement start date (
                  {formatIsoDateToIndian(agreementConflict.startDate)}
                  ). Choose a transfer date on or after the agreement start date.
                </AppText>
              </View>
            </SurfaceCard>
          ) : null}

          <View style={styles.sectionBlock}>
            <SectionHeader
              title="4. Review & Confirm Transfer"
              subtitle="Confirm the bed change details before updating occupancy"
            />

            <SurfaceCard style={styles.pickerCard}>
              <View style={styles.reviewRow}>
                <AppText variant="caption" color="textSecondary">
                  Resident
                </AppText>
                <AppText variant="bodyMedium" color="textPrimary">
                  {tenantName}
                </AppText>
              </View>
              <View style={styles.reviewRow}>
                <AppText variant="caption" color="textSecondary">
                  From Current Bed
                </AppText>
                <AppText variant="bodyMedium" color="textPrimary">
                  {currentBedLocationLabel}
                </AppText>
              </View>
              <View style={styles.reviewRow}>
                <AppText variant="caption" color="textSecondary">
                  To Target Vacant Bed
                </AppText>
                <AppText variant="bodyMedium" color="textPrimary">
                  {selectedTargetBed
                    ? selectedTargetBed.locationLabel
                    : 'Not selected'}
                </AppText>
              </View>
              <View style={styles.reviewRow}>
                <AppText variant="caption" color="textSecondary">
                  Transfer Date
                </AppText>
                <AppText variant="bodyMedium" color="textPrimary">
                  {transferDate.trim()
                    ? formatIsoDateToIndian(transferDate.trim())
                    : 'Not entered'}
                </AppText>
              </View>
              <View style={styles.reviewRow}>
                <AppText variant="caption" color="textSecondary">
                  New Stay Notes
                </AppText>
                <AppText variant="body" color="textSecondary">
                  {normalizedNotesPreview.ok && normalizedNotesPreview.notes
                    ? normalizedNotesPreview.notes
                    : 'None'}
                </AppText>
              </View>

              <AppButton
                label="Confirm Bed Transfer"
                variant="primary"
                fullWidth
                loading={isSubmitting || isMutating}
                disabled={!canSubmit}
                onPress={() => {
                  void handleConfirmTransfer();
                }}
              />
            </SurfaceCard>
          </View>
        </>
      )}
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  sectionBlock: {
    gap: Spacing.sm,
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
  guidanceBox: {
    width: '100%',
    padding: Spacing.md,
    borderRadius: Radii.md,
    borderWidth: LayoutConstants.borderWidth,
    gap: Spacing.xs,
  },
});
