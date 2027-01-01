import { RefreshCw } from 'lucide-react-native';
import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { FinanceFormScreenHeader } from '@/components/finance/finance-form-screen-header';
import { BrandedScreenBackground } from '@/components/ui/branded-screen-background';
import { BrandedBackground, Colors, MaxContentWidth, Radius, Spacing } from '@/constants/theme';
import {
  fetchAdminAppLaunchMetrics,
  flushLaunchAnalyticsQueue,
  getLocalAppLaunchMetrics,
} from '@/lib/launch-analytics';
import {
  formatDurationMs,
  type AppLaunchMetricsSummary,
} from '@/lib/launch-analytics-core';
import { useRouter } from 'expo-router';

const WINDOW_OPTIONS = [
  { days: 7, label: '7 Days' },
  { days: 30, label: '30 Days' },
  { days: 90, label: '90 Days' },
] as const;

type MetricTileProps = {
  label: string;
  value: string;
  subtitle?: string;
  tone?: 'default' | 'primary' | 'success' | 'danger';
};

function MetricTile({ label, value, subtitle, tone = 'default' }: MetricTileProps) {
  const valueColor =
    tone === 'primary'
      ? Colors.light.primary
      : tone === 'success'
        ? Colors.light.successText
        : tone === 'danger'
          ? Colors.light.expenseText
          : Colors.light.text;

  return (
    <View style={styles.metricTile}>
      <Text style={styles.metricLabel} numberOfLines={2}>
        {label}
      </Text>
      <Text style={[styles.metricValue, { color: valueColor }]} numberOfLines={1}>
        {value}
      </Text>
      {subtitle ? (
        <Text style={styles.metricSubtitle} numberOfLines={2}>
          {subtitle}
        </Text>
      ) : null}
    </View>
  );
}

export default function LaunchMetricsScreen() {
  const router = useRouter();
  const [windowDays, setWindowDays] = useState<number>(30);
  const [metrics, setMetrics] = useState<AppLaunchMetricsSummary>(() =>
    getLocalAppLaunchMetrics(30)
  );
  const [source, setSource] = useState<'admin_supabase' | 'local_device'>('local_device');
  const [infoNote, setInfoNote] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const loadMetrics = useCallback(async (days: number) => {
    setLoading(true);
    setInfoNote(null);
    try {
      await flushLaunchAnalyticsQueue();
      const adminResult = await fetchAdminAppLaunchMetrics(days);
      if (adminResult.ok) {
        setMetrics(adminResult.metrics);
        setSource('admin_supabase');
        setInfoNote(null);
      } else {
        setMetrics(getLocalAppLaunchMetrics(days));
        setSource('local_device');
        setInfoNote(adminResult.message);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadMetrics(windowDays);
  }, [loadMetrics, windowDays]);

  return (
    <SafeAreaView edges={['top', 'left', 'right', 'bottom']} style={styles.safeArea}>
      <BrandedScreenBackground gradientId="launchMetricsBgGrad" fadeHeight={220} />
      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}>
        <View style={styles.inner}>
          <FinanceFormScreenHeader
            title="App Launch Analytics"
            onBack={() => router.back()}
          />

          {/* Scope & Refresh Row */}
          <View style={styles.scopeBar}>
            <View style={styles.scopeBadge}>
              <Text style={styles.scopeBadgeText}>
                {source === 'admin_supabase' ? 'All BinRo Users (Admin)' : 'This Device Summary'}
              </Text>
            </View>
            <Pressable
              onPress={() => void loadMetrics(windowDays)}
              disabled={loading}
              accessibilityRole="button"
              accessibilityLabel="Refresh launch analytics"
              style={({ pressed }) => [styles.refreshBtn, pressed && styles.pressed]}>
              {loading ? (
                <ActivityIndicator size="small" color={Colors.light.primary} />
              ) : (
                <RefreshCw size={15} color={Colors.light.primary} strokeWidth={2.2} />
              )}
              <Text style={styles.refreshText}>Refresh</Text>
            </Pressable>
          </View>

          {infoNote ? (
            <View style={styles.infoBanner}>
              <Text style={styles.infoBannerText}>{infoNote}</Text>
            </View>
          ) : null}

          {/* Window Selector */}
          <View style={styles.windowRow}>
            {WINDOW_OPTIONS.map((opt) => {
              const active = windowDays === opt.days;
              return (
                <Pressable
                  key={opt.days}
                  onPress={() => setWindowDays(opt.days)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  style={({ pressed }) => [
                    styles.windowChip,
                    active && styles.windowChipActive,
                    pressed && styles.pressed,
                  ]}>
                  <Text
                    style={[
                      styles.windowChipText,
                      active && styles.windowChipTextActive,
                    ]}>
                    {opt.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          {/* Funnel & Reach */}
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Launch & Home Funnel</Text>
            <View style={styles.grid}>
              <MetricTile
                label="Unique Launch Users"
                value={String(metrics.totalUniqueLaunchUsers)}
                subtitle={`Last ${metrics.windowDays} days`}
              />
              <MetricTile
                label="Total App Launches"
                value={String(metrics.totalAppLaunches)}
                subtitle="Cold app starts"
              />
              <MetricTile
                label="Logged-In Users Opened"
                value={String(metrics.uniqueLoggedInUsers)}
                subtitle="Verified session"
                tone="primary"
              />
              <MetricTile
                label="Reached Home Screen"
                value={String(metrics.uniqueLoggedInUsersReachedHome)}
                subtitle="Logged-in & ready"
                tone="success"
              />
              <MetricTile
                label="Did Not Reach Home"
                value={String(metrics.usersDidNotReachHome)}
                subtitle={`${metrics.launchesDidNotReachHome} launch(es)`}
                tone={metrics.usersDidNotReachHome > 0 ? 'danger' : 'default'}
              />
              <MetricTile
                label="Failed Session Restores"
                value={String(metrics.failedSessionRestorations)}
                subtitle={`${metrics.totalAuthFailures} total auth failures`}
                tone={metrics.failedSessionRestorations > 0 ? 'danger' : 'default'}
              />
            </View>
          </View>

          {/* Active Users & Retention */}
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Active Logged-In Users (Home Ready)</Text>
            <View style={styles.grid}>
              <MetricTile label="Daily Active (DAU)" value={String(metrics.dau)} tone="primary" />
              <MetricTile label="Weekly Active (WAU)" value={String(metrics.wau)} tone="primary" />
              <MetricTile label="Monthly Active (MAU)" value={String(metrics.mau)} tone="primary" />
              <MetricTile
                label="Returning Users"
                value={String(metrics.returningUsers)}
                subtitle="Seen before window"
                tone="success"
              />
              <MetricTile
                label="First-Time Users"
                value={String(metrics.firstTimeUsers)}
                subtitle="New in window"
              />
            </View>
          </View>

          {/* Startup Performance */}
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Average Startup Timing</Text>
            <View style={styles.grid}>
              <MetricTile
                label="Launch → Home Ready"
                value={formatDurationMs(metrics.avgLaunchToHomeMs)}
                tone="primary"
              />
              <MetricTile
                label="Splash Duration"
                value={formatDurationMs(metrics.avgSplashDurationMs)}
              />
              <MetricTile
                label="Auth / Session Restore"
                value={formatDurationMs(metrics.avgAuthDurationMs)}
              />
              <MetricTile
                label="Home Loading"
                value={formatDurationMs(metrics.avgHomeLoadDurationMs)}
              />
            </View>
          </View>

          <Text style={styles.privacyNote}>
            Only non-sensitive identifiers and timing events are recorded. Passwords, tokens, emails, and phone numbers are never stored in analytics.
          </Text>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: BrandedBackground.baseColor,
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    alignItems: 'center',
    paddingHorizontal: Spacing.three,
    paddingBottom: Spacing.five,
  },
  inner: {
    width: '100%',
    maxWidth: MaxContentWidth,
    gap: Spacing.three,
  },
  scopeBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  scopeBadge: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: Radius.sm,
    backgroundColor: Colors.light.primaryMuted,
    borderWidth: 1,
    borderColor: Colors.light.primaryBorder,
  },
  scopeBadgeText: {
    fontSize: 12,
    fontWeight: '600',
    color: Colors.light.primary,
  },
  refreshBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.light.primaryBorder,
    backgroundColor: Colors.light.surface,
  },
  refreshText: {
    fontSize: 13,
    fontWeight: '600',
    color: Colors.light.primary,
  },
  infoBanner: {
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.light.border,
    backgroundColor: Colors.light.surface,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  infoBannerText: {
    fontSize: 12.5,
    lineHeight: 18,
    color: Colors.light.textSecondary,
  },
  windowRow: {
    flexDirection: 'row',
    gap: 8,
  },
  windowChip: {
    flex: 1,
    minHeight: 38,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.light.borderStrong,
    backgroundColor: Colors.light.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  windowChipActive: {
    borderColor: Colors.light.primary,
    backgroundColor: Colors.light.primary,
  },
  windowChipText: {
    fontSize: 13,
    fontWeight: '600',
    color: Colors.light.textSecondary,
  },
  windowChipTextActive: {
    color: Colors.light.surface,
  },
  section: {
    gap: 10,
  },
  sectionTitle: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '700',
    letterSpacing: 0.3,
    color: Colors.light.textSecondary,
    textTransform: 'uppercase',
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  metricTile: {
    width: '48%',
    flexGrow: 1,
    minWidth: 140,
    backgroundColor: Colors.light.surface,
    borderRadius: Radius.card,
    borderWidth: 1,
    borderColor: Colors.light.outline,
    padding: 13,
    gap: 4,
  },
  metricLabel: {
    fontSize: 12.5,
    lineHeight: 16,
    fontWeight: '500',
    color: Colors.light.textSecondary,
  },
  metricValue: {
    fontSize: 22,
    lineHeight: 28,
    fontWeight: '700',
  },
  metricSubtitle: {
    fontSize: 11.5,
    lineHeight: 15,
    color: Colors.light.textMuted,
  },
  privacyNote: {
    fontSize: 12,
    lineHeight: 17,
    color: Colors.light.textMuted,
    textAlign: 'center',
    paddingHorizontal: Spacing.two,
    paddingTop: Spacing.one,
  },
  pressed: {
    opacity: 0.72,
  },
});
