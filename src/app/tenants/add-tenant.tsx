import { useRouter } from 'expo-router';
import { ArrowLeft, UserPlus } from 'lucide-react-native';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { FinanceFormScreenHeader } from '@/components/finance/finance-form-screen-header';
import { Colors, MaxContentWidth, Spacing } from '@/constants/theme';

export default function AddTenantScreen() {
  const router = useRouter();

  return (
    <SafeAreaView edges={['top', 'left', 'right', 'bottom']} style={styles.safeArea}>
      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}>
        <View style={styles.inner}>
          <FinanceFormScreenHeader
            title="Add Tenant"
            subtitle="Specification pending"
            onBack={() => router.back()}
          />

          <View style={styles.card}>
            <View style={styles.iconWrap}>
              <UserPlus size={28} color={Colors.light.primary} strokeWidth={1.9} />
            </View>
            <Text style={styles.title}>Add Tenant — Specification Pending</Text>
            <Text style={styles.message}>
              The Add Tenant form fields, validation rules, and tenant creation workflow will be specified separately in PLAN.md. No unapproved inputs or mock save actions have been added here.
            </Text>

            <Pressable
              onPress={() => router.back()}
              accessibilityRole="button"
              accessibilityLabel="Back to Tenants"
              style={({ pressed }) => [styles.backActionButton, pressed && styles.pressed]}>
              <ArrowLeft size={16} color={Colors.light.surface} strokeWidth={2.2} />
              <Text style={styles.backActionText}>Back to Tenants</Text>
            </Pressable>
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: Colors.light.background,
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
  card: {
    backgroundColor: Colors.light.surface,
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: Colors.light.border,
    paddingHorizontal: Spacing.four,
    paddingVertical: Spacing.five,
    alignItems: 'center',
    gap: Spacing.three,
  },
  iconWrap: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: Colors.light.primaryMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    fontSize: 17,
    lineHeight: 23,
    fontWeight: '700',
    color: Colors.light.text,
    textAlign: 'center',
  },
  message: {
    fontSize: 13,
    lineHeight: 20,
    color: Colors.light.textSecondary,
    textAlign: 'center',
  },
  backActionButton: {
    marginTop: Spacing.one,
    flexDirection: 'row',
    gap: 8,
    height: 48,
    paddingHorizontal: Spacing.four,
    borderRadius: 14,
    backgroundColor: Colors.light.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  backActionText: {
    fontSize: 14,
    fontWeight: '600',
    color: Colors.light.surface,
  },
  pressed: {
    opacity: 0.78,
  },
});
