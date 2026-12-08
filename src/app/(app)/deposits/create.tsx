import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, RefreshControl, StyleSheet, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';

import { ScreenContainer, ScreenHeader } from '@/components/layout';
import {
  AppButton,
  AppIcon,
  AppInput,
  AppText,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  LoadingState,
  SectionHeader,
  StatusBadge,
  SurfaceCard,
} from '@/components/ui';
import { LayoutConstants, Radii, Spacing } from '@/constants/theme';
import { useAccess, usePermissions } from '@/features/access';
import {
  DEPOSIT_NOTES_MAX_LENGTH,
  type StayWithoutDepositOption,
  useDeposits,
  validateCreateDepositInput,
} from '@/features/deposits';
import { formatPaiseInr } from '@/features/financial';
import { buildBedLocationLabelMap, isValidUuid } from '@/features/payments';
import { useStructure } from '@/features/structure';
import { formatTenantPhoneDisplay } from '@/features/tenants';
import { useTheme } from '@/hooks/use-theme';
import {
  APP_ROUTES,
  buildDepositDetailRoute,
  buildTenantDetailRoute,
} from '@/types/navigation';
import { formatIsoDateToIndian } from '@/utils/format';

function parseOptionalUuidParam(raw: string | string[] | undefined): {
  provided: boolean;
  valid: boolean;
  value: string;
} {
  const str = Array.isArray(raw) ? raw[0] ?? '' : raw ?? '';
  const trimmed = str.trim();
  if (!trimmed) {
    return { provided: false, valid: false, value: '' };
  }
  return {
    provided: true,
    valid: isValidUuid(trimmed),
    value: trimmed,
  };
}

export default function CreateDepositScreen() {
  const { colors } = useTheme();
  const params = useLocalSearchParams<{
    tenantId?: string | string[];
    stayId?: string | string[];
  }>();

  const tenantParam = parseOptionalUuidParam(params.tenantId);
  const stayParam = parseOptionalUuidParam(params.stayId);
  const hasInvalidParam =
    (tenantParam.provided && !tenantParam.valid) ||
    (stayParam.provided && !stayParam.valid);

  const { activeProperty } = useAccess();
  const permissions = usePermissions();
  const { buildings, floors, rooms, beds } = useStructure();
  const {
    mutation,
    loadActiveStaysWithoutDeposit,
    createSecurityDeposit,
    clearActionError,
  } = useDeposits();

  const activePropertyId = activeProperty?.id ?? null;
  const activePropertyIdRef = useRef(activePropertyId);
  const submitGuardRef = useRef(false);

  const [isLoadingOptions, setIsLoadingOptions] = useState(true);
  const [optionsError, setOptionsError] = useState<string | null>(null);
  const [stayOptions, setStayOptions] = useState<StayWithoutDepositOption[]>(
    []
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedStayId, setSelectedStayId] = useState<string>(
    stayParam.valid ? stayParam.value : ''
  );
  const [expectedAmountInput, setExpectedAmountInput] = useState('');
  const [notesInput, setNotesInput] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [isAmbiguous, setIsAmbiguous] = useState(false);
  const [confirmVisible, setConfirmVisible] = useState(false);
  const [pendingNormalized, setPendingNormalized] = useState<{
    stayId: string;
    expectedAmountPaise: number | null;
    notes: string | null;
  } | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const hasAccess = Boolean(activeProperty && permissions.hasPropertyAccess);
  const canManage = permissions.canManageDeposits;

  useEffect(() => {
    activePropertyIdRef.current = activePropertyId;
    return () => {
      submitGuardRef.current = false;
      setFormError(null);
      setIsAmbiguous(false);
      setConfirmVisible(false);
      setPendingNormalized(null);
      clearActionError();
    };
  }, [activePropertyId, clearActionError]);

  const fetchOptions = useCallback(async () => {
    if (!hasAccess || !activePropertyId || !canManage || hasInvalidParam) {
      return;
    }
    setIsLoadingOptions(true);
    setOptionsError(null);
    const res = await loadActiveStaysWithoutDeposit();
    if (activePropertyIdRef.current !== activePropertyId) {
      return;
    }
    setIsLoadingOptions(false);
    if (!res.ok) {
      setOptionsError(res.error);
      setStayOptions([]);
      return;
    }
    setStayOptions(res.data);

    setSelectedStayId((prev) => {
      if (stayParam.valid && res.data.some((o) => o.stayId === stayParam.value)) {
        return stayParam.value;
      }
      if (
        tenantParam.valid &&
        res.data.some((o) => o.tenantId === tenantParam.value)
      ) {
        return (
          res.data.find((o) => o.tenantId === tenantParam.value)?.stayId ?? ''
        );
      }
      if (prev && res.data.some((o) => o.stayId === prev)) {
        return prev;
      }
      return res.data.length === 1 ? res.data[0].stayId : '';
    });
  }, [
    hasAccess,
    activePropertyId,
    canManage,
    hasInvalidParam,
    loadActiveStaysWithoutDeposit,
    stayParam.valid,
    stayParam.value,
    tenantParam.valid,
    tenantParam.value,
  ]);

  useEffect(() => {
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (!cancelled) {
        void fetchOptions();
      }
    });
    return () => {
      cancelled = true;
    };
  }, [fetchOptions]);

  const bedLocationMap = useMemo(
    () =>
      buildBedLocationLabelMap({
        propertyId: activePropertyId,
        buildings,
        floors,
        rooms,
        beds,
      }),
    [activePropertyId, buildings, floors, rooms, beds]
  );

  const filteredOptions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) {
      return stayOptions;
    }
    return stayOptions.filter((opt) => {
      const bedLabel = (bedLocationMap.get(opt.bedId) ?? '').toLowerCase();
      return (
        opt.tenantName.toLowerCase().includes(q) ||
        (opt.tenantPhoneE164 ?? '').toLowerCase().includes(q) ||
        bedLabel.includes(q)
      );
    });
  }, [stayOptions, searchQuery, bedLocationMap]);

  const selectedOption = useMemo(
    () => stayOptions.find((o) => o.stayId === selectedStayId) ?? null,
    [stayOptions, selectedStayId]
  );

  const handleBack = () => {
    if (router.canGoBack()) {
      router.back();
    } else if (tenantParam.valid) {
      router.replace(buildTenantDetailRoute(tenantParam.value));
    } else {
      router.replace(APP_ROUTES.DEPOSITS);
    }
  };

  if (hasInvalidParam) {
    return (
      <ScreenContainer
        header={
          <ScreenHeader
            title="Create Security Deposit"
            subtitle="Invalid link"
            showBack
            onBackPress={handleBack}
          />
        }>
        <ErrorState
          title="Invalid Deposit Link"
          message="The resident or stay identifier in this link is invalid."
          retryLabel="Back to Deposits"
          onRetry={() => router.replace(APP_ROUTES.DEPOSITS)}
        />
      </ScreenContainer>
    );
  }

  if (!activeProperty || !permissions.hasPropertyAccess) {
    return (
      <ScreenContainer
        header={
          <ScreenHeader
            title="Create Security Deposit"
            subtitle="Verifying access"
            showBack
            onBackPress={handleBack}
          />
        }>
        <LoadingState
          title="Verifying access..."
          description="Confirming active property permissions."
        />
      </ScreenContainer>
    );
  }

  if (!canManage) {
    return (
      <ScreenContainer
        header={
          <ScreenHeader
            title="Create Security Deposit"
            subtitle={`${activeProperty.name} · Read-only`}
            showBack
            onBackPress={handleBack}
          />
        }>
        <EmptyState
          icon="lock"
          title="Owner Access Required"
          description="Only the active property owner can create security deposits. Wardens and archived properties have read-only access."
          actionLabel="Back to Deposits"
          onActionPress={() => router.replace(APP_ROUTES.DEPOSITS)}
        />
      </ScreenContainer>
    );
  }

  const busy = isSubmitting || mutation.isMutating || mutation.isReconciling;

  const handleReviewSubmit = () => {
    if (busy) {
      return;
    }
    setFormError(null);
    setIsAmbiguous(false);
    clearActionError();

    const validation = validateCreateDepositInput({
      stayId: selectedStayId,
      expectedAmountRupeesInput: expectedAmountInput,
      notes: notesInput,
    });

    if (!validation.ok) {
      setFormError(validation.error);
      return;
    }

    setPendingNormalized(validation.value);
    setConfirmVisible(true);
  };

  const handleConfirmCreate = async () => {
    if (
      busy ||
      submitGuardRef.current ||
      !pendingNormalized ||
      !activePropertyId
    ) {
      return;
    }

    setConfirmVisible(false);
    submitGuardRef.current = true;
    setIsSubmitting(true);
    setFormError(null);
    setIsAmbiguous(false);

    try {
      const res = await createSecurityDeposit({
        stayId: pendingNormalized.stayId,
        expectedAmountRupeesInput: expectedAmountInput,
        notes: notesInput,
      });

      if (!res.ok) {
        setFormError(res.error);
        setIsAmbiguous(res.outcome === 'ambiguous');
        return;
      }

      if (activePropertyIdRef.current === activePropertyId) {
        router.replace(buildDepositDetailRoute(res.data.id));
      }
    } finally {
      submitGuardRef.current = false;
      setIsSubmitting(false);
    }
  };

  const preselectedStayMissing =
    !isLoadingOptions &&
    !optionsError &&
    ((stayParam.valid &&
      !stayOptions.some((o) => o.stayId === stayParam.value)) ||
      (tenantParam.valid &&
        !stayParam.valid &&
        !stayOptions.some((o) => o.tenantId === tenantParam.value)));

  return (
    <ScreenContainer
      refreshControl={
        <RefreshControl
          refreshing={isLoadingOptions}
          onRefresh={() => void fetchOptions()}
          tintColor={colors.primary}
          colors={[colors.primary]}
        />
      }
      header={
        <ScreenHeader
          title="Create Security Deposit"
          subtitle={`${activeProperty.name} · Owner action`}
          showBack
          onBackPress={handleBack}
          rightAction={<StatusBadge label="INR Only" tone="info" />}
        />
      }>
      {isLoadingOptions ? (
        <LoadingState
          title="Loading eligible stays..."
          description="Checking active resident stays without a security deposit record."
        />
      ) : optionsError ? (
        <ErrorState
          title="Could Not Load Active Stays"
          message={optionsError}
          onRetry={() => void fetchOptions()}
        />
      ) : stayOptions.length === 0 ? (
        <EmptyState
          icon="shield"
          title="No Eligible Active Stays"
          description={
            preselectedStayMissing
              ? 'This stay already has a security deposit record or is no longer active. Deposits are scoped one-to-one with an active stay.'
              : 'All active resident stays in this property already have a security deposit record, or no active stays exist yet.'
          }
          actionLabel="View Security Deposits"
          onActionPress={() => router.replace(APP_ROUTES.DEPOSITS)}
        />
      ) : (
        <>
          {preselectedStayMissing ? (
            <SurfaceCard
              style={{
                ...styles.banner,
                backgroundColor: colors.warningSurface,
                borderColor: colors.warningBorder,
              }}>
              <AppIcon name="warning" size="sm" color={colors.warning} />
              <AppText
                variant="caption"
                color="textPrimary"
                style={styles.flex}>
                The preselected stay already has a deposit or is not active. You
                can pick another eligible active stay below.
              </AppText>
            </SurfaceCard>
          ) : null}

          {formError ? (
            <SurfaceCard
              style={{
                ...styles.banner,
                backgroundColor: isAmbiguous
                  ? colors.warningSurface
                  : colors.errorSurface,
                borderColor: isAmbiguous
                  ? colors.warningBorder
                  : colors.errorBorder,
              }}>
              <AppIcon
                name={isAmbiguous ? 'warning' : 'error'}
                size="sm"
                color={isAmbiguous ? colors.warning : colors.error}
              />
              <AppText
                variant="caption"
                color={isAmbiguous ? 'warning' : 'error'}
                style={styles.flex}>
                {formError}
              </AppText>
            </SurfaceCard>
          ) : null}

          <SectionHeader
            title="1. Select Active Stay"
            subtitle="Only active stays without an existing deposit can be selected"
          />

          {stayOptions.length > 4 ? (
            <AppInput
              label="Filter Stays"
              value={searchQuery}
              onChangeText={setSearchQuery}
              editable={!busy}
              placeholder="Search resident name, phone, or bed"
            />
          ) : null}

          {filteredOptions.length === 0 ? (
            <SurfaceCard>
              <AppText variant="caption" color="textSecondary">
                No active stays match &ldquo;{searchQuery.trim()}&rdquo;.
              </AppText>
            </SurfaceCard>
          ) : (
            <View style={styles.optionStack}>
              {filteredOptions.map((opt) => {
                const isSelected = opt.stayId === selectedStayId;
                const bedLabel =
                  bedLocationMap.get(opt.bedId) ?? 'Assigned Bed';

                return (
                  <Pressable
                    key={opt.stayId}
                    accessibilityRole="button"
                    accessibilityState={{ selected: isSelected }}
                    disabled={busy}
                    onPress={() => {
                      setSelectedStayId(opt.stayId);
                      setFormError(null);
                    }}
                    style={[
                      styles.stayOptionCard,
                      {
                        backgroundColor: isSelected
                          ? colors.primarySurface
                          : colors.surface,
                        borderColor: isSelected
                          ? colors.primary
                          : colors.border,
                      },
                    ]}>
                    <View style={styles.rowBetween}>
                      <View style={styles.flex}>
                        <AppText variant="subheading" color="textPrimary">
                          {opt.tenantName}
                        </AppText>
                        <AppText variant="caption" color="textSecondary">
                          {bedLabel} · Checked in{' '}
                          {formatIsoDateToIndian(opt.checkInDate)}
                        </AppText>
                        {opt.tenantPhoneE164 ? (
                          <AppText variant="caption" color="textMuted">
                            {formatTenantPhoneDisplay(opt.tenantPhoneE164)}
                          </AppText>
                        ) : null}
                      </View>
                      <StatusBadge
                        label={isSelected ? 'Selected' : 'Active Stay'}
                        tone={isSelected ? 'success' : 'neutral'}
                      />
                    </View>
                  </Pressable>
                );
              })}
            </View>
          )}

          <SectionHeader
            title="2. Deposit Terms"
            subtitle="Expected amount and notes are recorded on creation and cannot be edited later"
          />

          <SurfaceCard style={styles.formCard}>
            <AppInput
              label="Expected Deposit Amount (₹ INR, Optional)"
              keyboardType="decimal-pad"
              value={expectedAmountInput}
              onChangeText={(next) => {
                setExpectedAmountInput(next);
                setFormError(null);
              }}
              editable={!busy}
              placeholder="e.g. 10000 (leave blank if not fixed)"
              helperText="Leave blank if no fixed target is agreed, or enter ₹0 or greater."
            />

            <AppInput
              label="Notes (Optional)"
              multiline
              numberOfLines={3}
              textAlignVertical="top"
              value={notesInput}
              onChangeText={(next) => {
                setNotesInput(next);
                setFormError(null);
              }}
              editable={!busy}
              maxLength={DEPOSIT_NOTES_MAX_LENGTH}
              placeholder="Optional agreement or handover deposit notes"
              helperText={`${notesInput.trim().length}/${DEPOSIT_NOTES_MAX_LENGTH} characters`}
            />

            <AppButton
              label={
                busy
                  ? 'Creating Deposit...'
                  : 'Review & Create Security Deposit'
              }
              variant="primary"
              fullWidth
              loading={busy}
              disabled={busy || !selectedOption}
              onPress={handleReviewSubmit}
            />
          </SurfaceCard>
        </>
      )}

      <ConfirmDialog
        visible={confirmVisible && pendingNormalized !== null && selectedOption !== null}
        icon="shield"
        title="Create Security Deposit?"
        message={
          selectedOption && pendingNormalized
            ? `Create a security deposit record for ${selectedOption.tenantName} (${bedLocationMap.get(selectedOption.bedId) ?? 'Active Stay'})?\n\nExpected amount: ${pendingNormalized.expectedAmountPaise !== null ? formatPaiseInr(pendingNormalized.expectedAmountPaise) : 'Not set'}${pendingNormalized.notes ? `\nNotes: ${pendingNormalized.notes}` : ''}\n\nNote: Expected amount and creation notes are immutable once saved.`
            : ''
        }
        confirmLabel="Create Deposit"
        onCancel={() => setConfirmVisible(false)}
        onConfirm={() => {
          void handleConfirmCreate();
        }}
      />
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  banner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.sm,
    padding: Spacing.md,
  },
  optionStack: {
    gap: Spacing.sm,
  },
  stayOptionCard: {
    padding: Spacing.md,
    borderRadius: Radii.lg,
    borderWidth: LayoutConstants.borderWidth,
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  formCard: {
    gap: Spacing.md,
  },
});
