import { StyleSheet, View } from 'react-native';
import { Image, type ImageSource } from 'expo-image';

import { AppIcon, AppText } from '@/components/ui';
import { Radii, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

export interface LoginHeroIllustrationProps {
  /**
   * Optional replacement artwork for final BinRo PG branding.
   * When omitted, renders a lightweight instant vector PG composition.
   */
  imageSource?: ImageSource;
  compact?: boolean;
}

/**
 * Lightweight, replaceable temporary PG & tenant management illustration
 * positioned below the tagline on the Login screen (Reference Image 1).
 */
export function LoginHeroIllustration({
  imageSource,
  compact = false,
}: LoginHeroIllustrationProps) {
  const { isDark } = useTheme();
  const height = compact ? 132 : 164;

  if (imageSource) {
    return (
      <View style={[styles.container, { height }]}>
        <Image
          source={imageSource}
          style={styles.customArtwork}
          contentFit="contain"
          accessibilityLabel="BinRo PG property and tenant management illustration"
        />
      </View>
    );
  }

  const cardBg = isDark ? '#172330' : '#EBF3FE';
  const tileBg = isDark ? '#1E2D3D' : '#FFFFFF';
  const tileBorder = isDark ? '#2B3E52' : '#D5E4FA';

  return (
    <View
      accessible
      accessibilityLabel="PG buildings, rent tracking, and tenant management illustration"
      style={[
        styles.container,
        styles.canvas,
        {
          height,
          backgroundColor: cardBg,
        },
      ]}>
      {/* Left PG Hostel Building */}
      <View
        style={[
          styles.buildingCard,
          {
            backgroundColor: tileBg,
            borderColor: tileBorder,
          },
        ]}>
        <View style={[styles.buildingRoof, { backgroundColor: '#60A5FA' }]} />
        <View style={styles.windowsGrid}>
          <View style={[styles.windowDot, { backgroundColor: '#93C5FD' }]} />
          <View style={[styles.windowDot, { backgroundColor: '#BFDBFE' }]} />
          <View style={[styles.windowDot, { backgroundColor: '#BFDBFE' }]} />
          <View style={[styles.windowDot, { backgroundColor: '#93C5FD' }]} />
        </View>
        <View style={styles.rentTag}>
          <AppText variant="badge" style={styles.rentTagText}>
            RENT
          </AppText>
        </View>
      </View>

      {/* Center PG Manager & Clipboard Card */}
      <View
        style={[
          styles.centerCard,
          {
            backgroundColor: tileBg,
            borderColor: '#93C5FD',
          },
        ]}>
        <View style={styles.avatarRow}>
          <View style={[styles.avatarBadge, { backgroundColor: '#DBEAFE' }]}>
            <AppIcon name="person" size={20} color="#1D4ED8" />
          </View>
          <View style={[styles.avatarBadgeSmall, { backgroundColor: '#FEF3C7' }]}>
            <AppIcon name="rupee" size={14} color="#D97706" />
          </View>
        </View>
        <View style={styles.checklistLines}>
          <View style={[styles.lineBar, { width: '82%', backgroundColor: '#2563EB' }]} />
          <View style={[styles.lineBar, { width: '64%', backgroundColor: '#93C5FD' }]} />
          <View style={[styles.lineBar, { width: '74%', backgroundColor: '#BFDBFE' }]} />
        </View>
      </View>

      {/* Right Tenants & Analytics Card */}
      <View
        style={[
          styles.buildingCard,
          {
            backgroundColor: tileBg,
            borderColor: tileBorder,
          },
        ]}>
        <View style={styles.tenantsStack}>
          <View style={[styles.tenantChip, { backgroundColor: '#FCE7F3' }]}>
            <AppIcon name="tenants" size={14} color="#BE185D" />
          </View>
          <View style={[styles.tenantChip, { backgroundColor: '#DCFCE7' }]}>
            <AppIcon name="bed" size={14} color="#15803D" />
          </View>
        </View>
        <View style={styles.chartBars}>
          <View style={[styles.chartBar, { height: 14, backgroundColor: '#93C5FD' }]} />
          <View style={[styles.chartBar, { height: 22, backgroundColor: '#2563EB' }]} />
          <View style={[styles.chartBar, { height: 18, backgroundColor: '#60A5FA' }]} />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    width: '100%',
    borderRadius: Radii.xl,
    overflow: 'hidden',
  },
  customArtwork: {
    width: '100%',
    height: '100%',
  },
  canvas: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    gap: Spacing.sm,
  },
  buildingCard: {
    flex: 1,
    height: '86%',
    borderRadius: Radii.lg,
    borderWidth: 1,
    padding: Spacing.sm,
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  buildingRoof: {
    width: '85%',
    height: 10,
    borderRadius: Radii.sm,
  },
  windowsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 5,
    width: 36,
  },
  windowDot: {
    width: 12,
    height: 12,
    borderRadius: 3,
  },
  rentTag: {
    backgroundColor: '#DBEAFE',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: Radii.sm,
  },
  rentTagText: {
    color: '#1D4ED8',
    fontSize: 10,
    fontWeight: '700',
  },
  centerCard: {
    flex: 1.25,
    height: '94%',
    borderRadius: Radii.lg,
    borderWidth: 1.25,
    padding: Spacing.sm + 2,
    justifyContent: 'space-between',
  },
  avatarRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  avatarBadge: {
    width: 38,
    height: 38,
    borderRadius: Radii.full,
    justifyContent: 'center',
    alignItems: 'center',
  },
  avatarBadgeSmall: {
    width: 26,
    height: 26,
    borderRadius: Radii.full,
    justifyContent: 'center',
    alignItems: 'center',
  },
  checklistLines: {
    gap: 6,
  },
  lineBar: {
    height: 7,
    borderRadius: Radii.full,
  },
  tenantsStack: {
    flexDirection: 'row',
    gap: 6,
  },
  tenantChip: {
    width: 28,
    height: 28,
    borderRadius: Radii.full,
    justifyContent: 'center',
    alignItems: 'center',
  },
  chartBars: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 6,
  },
  chartBar: {
    width: 10,
    borderRadius: 3,
  },
});
