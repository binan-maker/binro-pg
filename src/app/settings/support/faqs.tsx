import { useLocalSearchParams, useRouter } from 'expo-router';
import { Bot, ChevronDown, ChevronUp, Search, Ticket, X } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { FinanceFormScreenHeader } from '@/components/finance/finance-form-screen-header';
import { BrandedScreenBackground } from '@/components/ui/branded-screen-background';
import { BrandedBackground, Colors, MaxContentWidth, Spacing } from '@/constants/theme';
import { FAQ_CATEGORIES } from '@/lib/support-constants';
import { searchFaqs } from '@/lib/support-search';
import type { FaqCategory } from '@/types/profile-support';

function resolveCategoryParam(raw?: string): FaqCategory | 'all' {
  if (raw && FAQ_CATEGORIES.some((cat) => cat.value === raw)) {
    return raw as FaqCategory | 'all';
  }
  return 'all';
}

export default function FaqsScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ category?: string; query?: string }>();

  const [query, setQuery] = useState(typeof params.query === 'string' ? params.query : '');
  const [category, setCategory] = useState<FaqCategory | 'all'>(
    resolveCategoryParam(typeof params.category === 'string' ? params.category : undefined)
  );
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const results = useMemo(() => searchFaqs(query, { category }), [query, category]);

  return (
    <SafeAreaView edges={['top', 'left', 'right', 'bottom']} style={styles.safeArea}>
      <BrandedScreenBackground gradientId="faqsBgGrad" fadeHeight={220} />
      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}>
        <View style={styles.inner}>
          <FinanceFormScreenHeader
            title="FAQs"
            subtitle="Search BinRo PG help topics"
            onBack={() => router.back()}
          />

          <View style={styles.searchBar}>
            <Search size={18} color={Colors.light.textMuted} strokeWidth={2} />
            <TextInput
              value={query}
              onChangeText={setQuery}
              placeholder="Search questions or keywords..."
              placeholderTextColor={Colors.light.textDisabled}
              style={styles.searchInput}
              autoCorrect={false}
            />
            {query.length > 0 ? (
              <Pressable
                onPress={() => setQuery('')}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Clear FAQ search">
                <X size={17} color={Colors.light.textMuted} strokeWidth={2.2} />
              </Pressable>
            ) : null}
          </View>

          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.categoryRow}>
            {FAQ_CATEGORIES.map((cat) => {
              const selected = category === cat.value;
              return (
                <Pressable
                  key={cat.value}
                  onPress={() => setCategory(cat.value)}
                  accessibilityRole="tab"
                  accessibilityState={{ selected }}
                  style={({ pressed }) => [
                    styles.catChip,
                    selected && styles.catChipActive,
                    pressed && styles.pressed,
                  ]}>
                  <Text style={[styles.catChipText, selected && styles.catChipTextActive]}>
                    {cat.label}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>

          {results.length === 0 ? (
            <View style={styles.emptyCard}>
              <Text style={styles.emptyTitle}>No matching FAQs</Text>
              <Text style={styles.emptySubtitle}>
                Try a different keyword or ask the Help Assistant or raise a support ticket.
              </Text>
              <View style={styles.emptyBtns}>
                <Pressable
                  onPress={() => router.push('/settings/support/assistant')}
                  style={({ pressed }) => [styles.softBtn, pressed && styles.pressed]}>
                  <Bot size={16} color={Colors.light.primary} strokeWidth={2} />
                  <Text style={styles.softBtnText}>Ask Assistant</Text>
                </Pressable>
                <Pressable
                  onPress={() =>
                    router.push({
                      pathname: '/settings/support/create-ticket',
                      params: query.trim() ? { subject: query.trim() } : undefined,
                    })
                  }
                  style={({ pressed }) => [styles.solidBtn, pressed && styles.pressed]}>
                  <Ticket size={16} color={Colors.light.surface} strokeWidth={2} />
                  <Text style={styles.solidBtnText}>Raise Ticket</Text>
                </Pressable>
              </View>
            </View>
          ) : (
            <View style={styles.listStack}>
              {results.map((item) => {
                const expanded = expandedId === item.id;
                return (
                  <Pressable
                    key={item.id}
                    onPress={() => setExpandedId(expanded ? null : item.id)}
                    accessibilityRole="button"
                    accessibilityState={{ expanded }}
                    style={styles.faqCard}>
                    <View style={styles.faqHeader}>
                      <Text style={styles.faqQuestion}>{item.question}</Text>
                      {expanded ? (
                        <ChevronUp size={18} color={Colors.light.primary} strokeWidth={2.2} />
                      ) : (
                        <ChevronDown size={18} color={Colors.light.textMuted} strokeWidth={2.2} />
                      )}
                    </View>
                    {expanded ? <Text style={styles.faqAnswer}>{item.answer}</Text> : null}
                  </Pressable>
                );
              })}
            </View>
          )}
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
    gap: 14,
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 48,
    paddingHorizontal: 14,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.light.primaryBorder,
    backgroundColor: Colors.light.surface,
  },
  searchInput: {
    flex: 1,
    fontSize: 14.5,
    color: Colors.light.text,
    paddingVertical: 8,
  },
  categoryRow: {
    gap: 8,
    paddingVertical: 2,
  },
  catChip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: Colors.light.border,
    backgroundColor: Colors.light.surface,
  },
  catChipActive: {
    backgroundColor: Colors.light.primary,
    borderColor: Colors.light.primary,
  },
  catChipText: {
    fontSize: 13,
    fontWeight: '600',
    color: Colors.light.textSecondary,
  },
  catChipTextActive: {
    color: Colors.light.surface,
  },
  listStack: {
    gap: 10,
  },
  faqCard: {
    backgroundColor: Colors.light.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.light.border,
    padding: 15,
    gap: 8,
  },
  faqHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  faqQuestion: {
    flex: 1,
    fontSize: 14.5,
    lineHeight: 20,
    fontWeight: '600',
    color: Colors.light.text,
  },
  faqAnswer: {
    fontSize: 13.5,
    lineHeight: 21,
    color: Colors.light.textSecondary,
  },
  emptyCard: {
    backgroundColor: Colors.light.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.light.border,
    padding: 24,
    alignItems: 'center',
    gap: 10,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: Colors.light.text,
  },
  emptySubtitle: {
    fontSize: 13.5,
    lineHeight: 19,
    color: Colors.light.textMuted,
    textAlign: 'center',
  },
  emptyBtns: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 4,
  },
  softBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 10,
    backgroundColor: Colors.light.primaryMuted,
    borderWidth: 1,
    borderColor: Colors.light.primaryBorder,
  },
  softBtnText: {
    fontSize: 13.5,
    fontWeight: '600',
    color: Colors.light.primary,
  },
  solidBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 10,
    backgroundColor: Colors.light.primary,
  },
  solidBtnText: {
    fontSize: 13.5,
    fontWeight: '600',
    color: Colors.light.surface,
  },
  pressed: {
    opacity: 0.72,
  },
});
