import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import {
  AppIcon,
  AppText,
  StatusBadge,
  SurfaceCard,
} from '@/components/ui';
import { LayoutConstants, Radii, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

import { useAccess } from './access-context-core';

export interface PropertySwitcherCardProps {
  compact?: boolean;
}

export function PropertySwitcherCard({
  compact = false,
}: PropertySwitcherCardProps) {
  const { colors } = useTheme();
  const {
    properties,
    activeProperty,
    activePropertyId,
    hasMultipleProperties,
    isRefreshing,
    switchActiveProperty,
  } = useAccess();

  const [switchError, setSwitchError] = useState<string | null>(null);
  const [switchingPropertyId, setSwitchingPropertyId] = useState<string | null>(
    null
  );

  if (!activeProperty) {
    return null;
  }

  const handleSelectProperty = async (propertyId: string) => {
    if (
      propertyId === activePropertyId ||
      switchingPropertyId !== null ||
      isRefreshing
    ) {
      return;
    }

    setSwitchError(null);
    setSwitchingPropertyId(propertyId);
    try {
      const result = await switchActiveProperty(propertyId);
      if (!result.ok) {
        setSwitchError(result.error);
      }
    } finally {
      setSwitchingPropertyId(null);
    }
  };

  return (
    <SurfaceCard style={styles.card}>
      <View style={styles.headerRow}>
        <View style={styles.titleBlock}>
          <AppText variant={compact ? 'label' : 'subheading'} color="textPrimary">
            Active PG / Property
          </AppText>
          <AppText variant="caption" color="textSecondary">
            {hasMultipleProperties
              ? `${properties.length} active properties · Tap to switch role & workspace`
              : `${activeProperty.city ? `${activeProperty.city}, ${activeProperty.state}` : 'Active property'} · ${activeProperty.currencyCode}`}
          </AppText>
        </View>
        <StatusBadge
          label={activeProperty.role === 'owner' ? 'Owner' : 'Warden'}
          tone={activeProperty.role === 'owner' ? 'success' : 'info'}
        />
      </View>

      {switchError ? (
        <View
          style={[
            styles.errorBanner,
            {
              backgroundColor: colors.errorSurface,
              borderColor: colors.errorBorder,
            },
          ]}>
          <AppIcon name="error" size="sm" color={colors.error} />
          <AppText variant="caption" color="error" style={styles.bannerText}>
            {switchError}
          </AppText>
        </View>
      ) : null}

      {hasMultipleProperties ? (
        <View style={styles.propertyList}>
          {properties.map((property) => {
            const isSelected = property.id === activePropertyId;
            const isSwitchingThis = switchingPropertyId === property.id;
            const locationLabel = [property.city, property.state]
              .filter(Boolean)
              .join(', ');

            return (
              <Pressable
                key={property.id}
                accessibilityRole="button"
                accessibilityState={{ selected: isSelected }}
                disabled={switchingPropertyId !== null || isRefreshing}
                onPress={() => {
                  void handleSelectProperty(property.id);
                }}
                style={[
                  styles.propertyChip,
                  {
                    backgroundColor: isSelected
                      ? colors.primarySurface
                      : colors.surfaceSubtle,
                    borderColor: isSelected ? colors.primary : colors.border,
                    opacity:
                      switchingPropertyId !== null && !isSwitchingThis
                        ? 0.65
                        : 1,
                  },
                ]}>
                <View style={styles.chipTextBlock}>
                  <AppText
                    variant="bodyMedium"
                    color={isSelected ? 'primary' : 'textPrimary'}>
                    {property.name}
                  </AppText>
                  <AppText variant="caption" color="textSecondary">
                    {isSwitchingThis
                      ? 'Verifying access...'
                      : locationLabel || 'Active PG property'}
                  </AppText>
                </View>

                <StatusBadge
                  label={property.role === 'owner' ? 'Owner' : 'Warden'}
                  tone={property.role === 'owner' ? 'success' : 'info'}
                />
              </Pressable>
            );
          })}
        </View>
      ) : (
        <SurfaceCard subtle style={styles.singleSummary}>
          <AppText variant="bodyMedium" color="textPrimary">
            {activeProperty.name}
          </AppText>
          <AppText variant="caption" color="textSecondary">
            {activeProperty.role === 'owner'
              ? 'Owner access · Full property, inventory, staff, and financial management'
              : 'Warden access · Resident & stay management; inventory & financial ledger read-only'}
          </AppText>
        </SurfaceCard>
      )}
    </SurfaceCard>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: Spacing.md,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.md,
  },
  titleBlock: {
    flex: 1,
    gap: Spacing.xxs,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    padding: Spacing.md,
    borderRadius: Radii.md,
    borderWidth: LayoutConstants.borderWidth,
  },
  bannerText: {
    flex: 1,
  },
  propertyList: {
    gap: Spacing.sm,
  },
  propertyChip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.md,
    padding: Spacing.md,
    borderRadius: Radii.md,
    borderWidth: LayoutConstants.borderWidth,
  },
  chipTextBlock: {
    flex: 1,
    gap: Spacing.xxs,
  },
  singleSummary: {
    gap: Spacing.xxs,
  },
});
