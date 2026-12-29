import {
  Building2,
  ChevronRight,
  DoorOpen,
  Search,
  User,
  X,
} from 'lucide-react-native';
import { Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { Colors, Spacing } from '@/constants/theme';
import type { SearchResultItem } from '@/types/home';

type GlobalSearchBarProps = {
  query: string;
  onChangeQuery: (value: string) => void;
  results: readonly SearchResultItem[];
  onSelectResult: (item: SearchResultItem) => void;
};

export function GlobalSearchBar({
  query,
  onChangeQuery,
  results,
  onSelectResult,
}: GlobalSearchBarProps) {
  const hasQuery = query.trim().length > 0;

  return (
    <View style={styles.wrapper}>
      <View style={styles.inputContainer}>
        <Search size={21} color={Colors.light.textMuted} strokeWidth={1.9} />
        <TextInput
          value={query}
          onChangeText={onChangeQuery}
          placeholder="Search Raghav or room 101..."
          placeholderTextColor={Colors.light.textMuted}
          returnKeyType="search"
          autoCorrect={false}
          autoCapitalize="none"
          accessibilityLabel="Search tenants, rooms, and properties"
          style={styles.input}
        />
        {hasQuery ? (
          <Pressable
            onPress={() => onChangeQuery('')}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Clear search"
            style={({ pressed }) => [styles.clearButton, pressed && styles.pressed]}>
            <X size={16} color={Colors.light.textSecondary} strokeWidth={2.2} />
          </Pressable>
        ) : null}
      </View>

      {hasQuery ? (
        <View style={styles.resultsCard}>
          {results.length > 0 ? (
            <>
              <Text style={styles.resultsHeader}>
                Mock search results ({results.length})
              </Text>
              {results.map((item, index) => {
                const isLast = index === results.length - 1;
                return (
                  <Pressable
                    key={`${item.kind}-${item.id}`}
                    onPress={() => onSelectResult(item)}
                    accessibilityRole="button"
                    accessibilityLabel={`${item.title}, ${item.subtitle}`}
                    style={({ pressed }) => [
                      styles.resultRow,
                      !isLast && styles.resultDivider,
                      pressed && styles.resultPressed,
                    ]}>
                    <View style={styles.resultIconWrap}>
                      {item.kind === 'tenant' ? (
                        <User size={18} color={Colors.light.primary} strokeWidth={1.9} />
                      ) : item.kind === 'room' ? (
                        <DoorOpen size={18} color={Colors.light.primary} strokeWidth={1.9} />
                      ) : (
                        <Building2 size={18} color={Colors.light.primary} strokeWidth={1.9} />
                      )}
                    </View>
                    <View style={styles.resultTextWrap}>
                      <Text style={styles.resultTitle} numberOfLines={1}>
                        {item.title}
                      </Text>
                      <Text style={styles.resultSubtitle} numberOfLines={1}>
                        {item.subtitle}
                      </Text>
                    </View>
                    <ChevronRight size={17} color={Colors.light.textMuted} strokeWidth={2} />
                  </Pressable>
                );
              })}
            </>
          ) : (
            <View style={styles.emptyResults}>
              <Text style={styles.emptyTitle}>No matching records</Text>
              <Text style={styles.emptySubtitle}>
                Try searching for &ldquo;Raghav&rdquo;, &ldquo;room 101&rdquo;, or a property name.
              </Text>
            </View>
          )}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    gap: Spacing.two,
  },
  inputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    minHeight: 50,
    backgroundColor: Colors.light.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.light.primaryBorder,
    paddingHorizontal: 14,
    ...Platform.select({
      ios: {
        shadowColor: Colors.light.shadow,
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.05,
        shadowRadius: 8,
      },
      android: {
        elevation: 1,
      },
      web: {
        boxShadow: '0 2px 8px rgba(15, 23, 42, 0.05)',
      },
    }),
  },
  input: {
    flex: 1,
    fontSize: 15,
    color: Colors.light.text,
    paddingVertical: 12,
  },
  clearButton: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: Colors.light.backgroundElement,
    alignItems: 'center',
    justifyContent: 'center',
  },
  resultsCard: {
    backgroundColor: Colors.light.surface,
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: Colors.light.border,
    overflow: 'hidden',
  },
  resultsHeader: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '600',
    letterSpacing: 0.4,
    textTransform: 'uppercase',
    color: Colors.light.textSecondary,
    paddingHorizontal: Spacing.three,
    paddingTop: 12,
    paddingBottom: 8,
    backgroundColor: Colors.light.background,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: Colors.light.border,
  },
  resultRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: Spacing.three,
    paddingVertical: 13,
  },
  resultDivider: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: Colors.light.border,
  },
  resultPressed: {
    backgroundColor: Colors.light.background,
  },
  resultIconWrap: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: Colors.light.primaryMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  resultTextWrap: {
    flex: 1,
    gap: 2,
  },
  resultTitle: {
    fontSize: 14.5,
    lineHeight: 20,
    fontWeight: '500',
    color: Colors.light.text,
  },
  resultSubtitle: {
    fontSize: 13,
    lineHeight: 18,
    color: Colors.light.textSecondary,
  },
  emptyResults: {
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.four,
    alignItems: 'center',
  },
  emptyTitle: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '600',
    color: Colors.light.text,
    marginBottom: 4,
  },
  emptySubtitle: {
    fontSize: 13.5,
    lineHeight: 19,
    color: Colors.light.textSecondary,
    textAlign: 'center',
  },
  pressed: {
    opacity: 0.7,
  },
});
