import { useEffect, useState } from 'react';
import { Pressable, RefreshControl, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';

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
import {
  PropertySwitcherCard,
  useAccess,
  usePermissions,
} from '@/features/access';
import {
  TENANT_SEARCH_MAX_LENGTH,
  TenantActionErrorBanner,
  TenantFormModal,
  type TenantFormModalConfig,
  TenantStayStatusBanner,
  type TenantDirectoryFilter,
  formatStayLocationLabel,
  formatTenantPhoneDisplay,
  getTenantStayBadgeConfig,
  useTenants,
} from '@/features/tenants';
import { useTheme } from '@/hooks/use-theme';
import { buildTenantDetailRoute } from '@/types/navigation';
import { formatIsoDateToIndian } from '@/utils/format';

const FILTER_OPTIONS: {
  key: TenantDirectoryFilter;
  label: string;
}[] = [
  { key: 'all', label: 'All' },
  { key: 'active', label: 'Active' },
  { key: 'with_active_stay', label: 'Active Stay' },
  { key: 'archived', label: 'Archived' },
];

export default function TenantsScreen() {
  const { colors } = useTheme();
  const {
    activeProperty,
    hasMultipleProperties,
    isRefreshing: isAccessRefreshing,
  } = useAccess();
  const permissions = usePermissions();
  const {
    propertyId,
    loadStatus,
    stayStatus,
    searchQuery,
    filter,
    items,
    totalCount,
    hasMore,
    isLoadingMore,
    isRefreshing,
    isMutating,
    loadError,
    stayError,
    actionError,
    refreshDirectory,
    loadMore,
    setSearchQuery,
    setFilter,
    createTenant,
    updateTenant,
    clearActionError,
  } = useTenants();

  const [formConfig, setFormConfig] = useState<TenantFormModalConfig | null>(
    null
  );
  const [draftSearchState, setDraftSearchState] = useState<{
    propertyId: string | null;
    text: string;
  }>({
    propertyId,
    text: searchQuery,
  });

  const draftSearch =
    draftSearchState.propertyId === propertyId ? draftSearchState.text : '';

  useEffect(() => {
    if (!propertyId) {
      return;
    }
    if (draftSearch === searchQuery) {
      return;
    }
    const timer = setTimeout(() => {
      void setSearchQuery(draftSearch);
    }, 280);
    return () => {
      clearTimeout(timer);
    };
  }, [draftSearch, searchQuery, propertyId, setSearchQuery]);

  const canManage = permissions.canManageTenants;
  const roleBadgeLabel =
    permissions.role === 'owner'
      ? 'Owner · Manage'
      : permissions.role === 'warden'
        ? 'Warden · Manage'
        : 'Restricted';

  if (!activeProperty || !permissions.hasPropertyAccess) {
    return (
      <ScreenContainer
        hasBottomTabBar
        header={<ScreenHeader title="Tenants" subtitle="Resident directory" />}>
        <LoadingState
          title="Verifying access..."
          description="Confirming your active property permissions."
        />
      </ScreenContainer>
    );
  }

  const isInitialLoading = loadStatus === 'idle' || loadStatus === 'loading';
  const hasSearchOrFilter =
    searchQuery.trim().length > 0 || filter !== 'all';

  const handleClearSearchAndFilter = () => {
    setDraftSearchState({ propertyId, text: '' });
    if (filter !== 'all') {
      void setFilter('all');
    } else if (searchQuery !== '') {
      void setSearchQuery('');
    }
  };

  const countSubtitle = (() => {
    if (isInitialLoading) {
      return 'Loading residents...';
    }
    if (totalCount !== null) {
      return `${totalCount} resident${totalCount === 1 ? '' : 's'} matching`;
    }
    return `${items.length} resident${items.length === 1 ? '' : 's'} loaded`;
  })();

  return (
    <ScreenContainer
      hasBottomTabBar
      refreshControl={
        <RefreshControl
          refreshing={isRefreshing}
          onRefresh={() => {
            void refreshDirectory();
          }}
          tintColor={colors.primary}
          colors={[colors.primary]}
        />
      }
      header={
        <ScreenHeader
          title="Tenants"
          subtitle={`${activeProperty.name} · Resident directory`}
          rightAction={
            <StatusBadge
              label={roleBadgeLabel}
              tone={canManage ? 'success' : 'neutral'}
            />
          }
        />
      }>
      {hasMultipleProperties ? <PropertySwitcherCard compact /> : null}

      <SurfaceCard style={styles.controlsCard}>
        <AppInput
          placeholder="Search by resident name or phone..."
          value={draftSearch}
          onChangeText={(text) =>
            setDraftSearchState({ propertyId, text })
          }
          onSubmitEditing={() => {
            if (draftSearch !== searchQuery) {
              void setSearchQuery(draftSearch);
            }
          }}
          returnKeyType="search"
          maxLength={TENANT_SEARCH_MAX_LENGTH}
          autoCapitalize="none"
          autoCorrect={false}
          trailingAccessory={
            draftSearch.length > 0 ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Clear search"
                onPress={() => {
                  setDraftSearchState({ propertyId, text: '' });
                  void setSearchQuery('');
                }}
                style={styles.clearIconBtn}>
                <AppIcon name="close" size="sm" color={colors.textSecondary} />
              </Pressable>
            ) : (
              <AppIcon name="tenants" size="sm" color={colors.textMuted} />
            )
          }
        />

        <View style={styles.filterRow}>
          {FILTER_OPTIONS.map((option) => {
            const isSelected = filter === option.key;
            return (
              <Pressable
                key={option.key}
                accessibilityRole="button"
                accessibilityState={{ selected: isSelected }}
                onPress={() => {
                  if (filter !== option.key) {
                    void setFilter(option.key);
                  }
                }}
                style={[
                  styles.filterChip,
                  {
                    backgroundColor: isSelected
                      ? colors.primarySurface
                      : colors.surfaceSubtle,
                    borderColor: isSelected ? colors.primary : colors.border,
                  },
                ]}>
                <AppText
                  variant="caption"
                  color={isSelected ? 'primary' : 'textSecondary'}>
                  {option.label}
                </AppText>
              </Pressable>
            );
          })}
        </View>
      </SurfaceCard>

      <TenantStayStatusBanner
        stayStatus={stayStatus}
        stayError={stayError}
        isRetrying={isRefreshing}
        onRetry={() => {
          void refreshDirectory();
        }}
      />

      <TenantActionErrorBanner
        message={actionError}
        onDismiss={clearActionError}
      />

      <SectionHeader
        title="Residents"
        subtitle={countSubtitle}
        actionLabel={canManage ? '+ Add Tenant' : undefined}
        onActionPress={
          canManage
            ? () => {
                if (isMutating) return;
                clearActionError();
                setFormConfig({ mode: 'create' });
              }
            : undefined
        }
      />

      {isInitialLoading || isAccessRefreshing ? (
        <LoadingState
          title="Loading tenants..."
          description="Fetching resident profiles and active stay status."
        />
      ) : loadStatus === 'error' ? (
        <ErrorState
          title="Could Not Load Tenants"
          message={
            loadError ||
            'Unable to fetch tenant profiles for this property right now.'
          }
          onRetry={() => {
            void refreshDirectory();
          }}
        />
      ) : items.length === 0 ? (
        hasSearchOrFilter ? (
          <EmptyState
            icon="tenants"
            title="No Matching Tenants"
            description="No resident profiles matched your current search or filter."
            actionLabel="Clear Search & Filters"
            onActionPress={handleClearSearchAndFilter}
          />
        ) : (
          <EmptyState
            icon="tenants"
            title="No Tenants Added Yet"
            description={
              canManage
                ? 'Add resident profiles to keep verified phone numbers, emergency contacts, and stay history organized.'
                : 'No resident profiles exist in this property yet.'
            }
            actionLabel={canManage ? 'Add First Tenant' : undefined}
            onActionPress={
              canManage
                ? () => {
                    clearActionError();
                    setFormConfig({ mode: 'create' });
                  }
                : undefined
            }
          />
        )
      ) : (
        <View style={styles.listStack}>
          {items.map((item) => {
            const { tenant, activeStay } = item;
            const stayBadge = getTenantStayBadgeConfig(item);
            const isArchived = tenant.status === 'archived';

            return (
              <SurfaceCard key={tenant.id} padded={false}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Open tenant profile ${tenant.fullName}`}
                  onPress={() => {
                    router.push(buildTenantDetailRoute(tenant.id));
                  }}
                  style={({ pressed }) => [
                    styles.tenantRow,
                    pressed && { backgroundColor: colors.surfaceSubtle },
                  ]}>
                  <View
                    style={[
                      styles.avatarWell,
                      {
                        backgroundColor: isArchived
                          ? colors.surfaceSubtle
                          : colors.primarySurface,
                      },
                    ]}>
                    <AppIcon
                      name="person"
                      size="md"
                      color={isArchived ? colors.textSecondary : colors.primary}
                    />
                  </View>

                  <View style={styles.tenantBody}>
                    <View style={styles.titleRow}>
                      <AppText
                        variant="subheading"
                        color="textPrimary"
                        style={styles.tenantName}
                        numberOfLines={1}>
                        {tenant.fullName}
                      </AppText>
                      <StatusBadge
                        label={isArchived ? 'Archived' : 'Active'}
                        tone={isArchived ? 'neutral' : 'info'}
                      />
                    </View>

                    <AppText variant="caption" color="textSecondary">
                      {tenant.phoneE164
                        ? formatTenantPhoneDisplay(tenant.phoneE164)
                        : 'No primary phone recorded'}
                      {tenant.emergencyContactName
                        ? ` · Emergency: ${tenant.emergencyContactName}`
                        : ''}
                    </AppText>

                    <View style={styles.stayMetaRow}>
                      <StatusBadge
                        label={stayBadge.label}
                        tone={stayBadge.tone}
                      />
                      {activeStay ? (
                        <AppText
                          variant="caption"
                          color="textSecondary"
                          numberOfLines={1}
                          style={styles.stayDateText}>
                          Since {formatIsoDateToIndian(activeStay.checkInDate)}
                        </AppText>
                      ) : null}
                    </View>

                    {activeStay?.location ? (
                      <AppText
                        variant="caption"
                        color="textMuted"
                        numberOfLines={1}>
                        {formatStayLocationLabel(activeStay.location)}
                      </AppText>
                    ) : null}
                  </View>

                  <AppIcon
                    name="chevronRight"
                    size="md"
                    color={colors.textMuted}
                  />
                </Pressable>
              </SurfaceCard>
            );
          })}

          {hasMore ? (
            <View style={styles.loadMoreBox}>
              <AppButton
                label="Load More Tenants"
                variant="outline"
                loading={isLoadingMore}
                disabled={isLoadingMore || isRefreshing}
                onPress={() => {
                  void loadMore();
                }}
              />
            </View>
          ) : null}
        </View>
      )}

      <TenantFormModal
        visible={formConfig !== null}
        config={formConfig}
        onClose={() => setFormConfig(null)}
        onCreateTenant={createTenant}
        onUpdateTenant={updateTenant}
      />
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  controlsCard: {
    gap: Spacing.md,
  },
  clearIconBtn: {
    padding: Spacing.xxs,
  },
  filterRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.xs,
  },
  filterChip: {
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    borderRadius: Radii.md,
    borderWidth: LayoutConstants.borderWidth,
  },
  listStack: {
    gap: Spacing.md,
  },
  tenantRow: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: Spacing.lg,
    gap: Spacing.md,
  },
  avatarWell: {
    width: 44,
    height: 44,
    borderRadius: Radii.full,
    justifyContent: 'center',
    alignItems: 'center',
  },
  tenantBody: {
    flex: 1,
    gap: Spacing.xs,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  tenantName: {
    flex: 1,
  },
  stayMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: Spacing.sm,
    marginTop: Spacing.xxs,
  },
  stayDateText: {
    flexShrink: 1,
  },
  loadMoreBox: {
    paddingTop: Spacing.xs,
  },
});
