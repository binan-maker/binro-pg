import { useRouter } from 'expo-router';
import type { ReactNode } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { FinanceFormScreenHeader } from '@/components/finance/finance-form-screen-header';
import { BrandedScreenBackground } from '@/components/ui/branded-screen-background';
import { BrandedBackground, Colors, MaxContentWidth, Spacing } from '@/constants/theme';

export type PolicySection = {
  heading: string;
  body?: string;
  bullets?: readonly string[];
};

type PolicyDocumentScreenProps = {
  title: string;
  subtitle?: string;
  lastUpdated?: string;
  gradientId: string;
  intro?: string;
  sections: readonly PolicySection[];
  footer?: ReactNode;
};

export function PolicyDocumentScreen({
  title,
  subtitle,
  lastUpdated,
  gradientId,
  intro,
  sections,
  footer,
}: PolicyDocumentScreenProps) {
  const router = useRouter();

  return (
    <SafeAreaView edges={['top', 'left', 'right', 'bottom']} style={styles.safeArea}>
      <BrandedScreenBackground gradientId={gradientId} />
      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}>
        <View style={styles.inner}>
          <FinanceFormScreenHeader
            title={title}
            subtitle={subtitle}
            onBack={() => router.back()}
          />

          <View style={styles.documentCard}>
            {lastUpdated ? (
              <View style={styles.metaBar}>
                <Text style={styles.metaText}>Last updated: {lastUpdated}</Text>
              </View>
            ) : null}

            {intro ? <Text style={styles.intro}>{intro}</Text> : null}

            <View style={styles.sectionsWrap}>
              {sections.map((section) => (
                <View key={section.heading} style={styles.sectionBlock}>
                  <Text style={styles.sectionHeading}>{section.heading}</Text>
                  {section.body ? <Text style={styles.body}>{section.body}</Text> : null}
                  {section.bullets && section.bullets.length > 0 ? (
                    <View style={styles.bulletList}>
                      {section.bullets.map((bullet) => (
                        <View key={bullet} style={styles.bulletRow}>
                          <Text style={styles.bulletDot}>•</Text>
                          <Text style={styles.bulletText}>{bullet}</Text>
                        </View>
                      ))}
                    </View>
                  ) : null}
                </View>
              ))}
            </View>
          </View>

          {footer}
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
  documentCard: {
    backgroundColor: Colors.light.surface,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: Colors.light.border,
    padding: Spacing.three + 2,
    gap: Spacing.three,
  },
  metaBar: {
    alignSelf: 'flex-start',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
    backgroundColor: Colors.light.primaryMuted,
    borderWidth: 1,
    borderColor: Colors.light.primaryBorder,
  },
  metaText: {
    fontSize: 12,
    fontWeight: '600',
    color: Colors.light.primary,
  },
  intro: {
    fontSize: 14,
    lineHeight: 21,
    color: Colors.light.textSecondary,
  },
  sectionsWrap: {
    gap: Spacing.three,
  },
  sectionBlock: {
    gap: 6,
  },
  sectionHeading: {
    fontSize: 15.5,
    lineHeight: 21,
    fontWeight: '600',
    color: Colors.light.text,
  },
  body: {
    fontSize: 14,
    lineHeight: 21,
    color: Colors.light.textSecondary,
  },
  bulletList: {
    gap: 6,
    marginTop: 2,
  },
  bulletRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  bulletDot: {
    fontSize: 15,
    lineHeight: 21,
    color: Colors.light.primary,
    fontWeight: '700',
  },
  bulletText: {
    flex: 1,
    fontSize: 13.5,
    lineHeight: 20,
    color: Colors.light.textSecondary,
  },
});
