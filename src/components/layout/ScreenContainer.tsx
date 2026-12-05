import { type ReactElement, type ReactNode } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  type RefreshControlProps,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { SafeAreaView, type Edge } from 'react-native-safe-area-context';

import { LayoutConstants, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

export interface ScreenContainerProps {
  children: ReactNode;
  header?: ReactNode;
  scrollable?: boolean;
  edges?: Edge[];
  hasBottomTabBar?: boolean;
  refreshControl?: ReactElement<RefreshControlProps>;
}

export function ScreenContainer({
  children,
  header,
  scrollable = true,
  edges = ['top', 'left', 'right'],
  hasBottomTabBar = false,
  refreshControl,
}: ScreenContainerProps) {
  const { colors } = useTheme();
  const bottomPadding = hasBottomTabBar ? Spacing.xxl : Spacing.xxxl;

  return (
    <SafeAreaView
      edges={edges}
      style={[styles.safeArea, { backgroundColor: colors.background }]}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        {header}
        {scrollable ? (
          <ScrollView
            style={styles.flex}
            contentContainerStyle={[
              styles.scrollContent,
              { paddingBottom: bottomPadding },
            ]}
            refreshControl={refreshControl}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}>
            <View style={styles.inner}>{children}</View>
          </ScrollView>
        ) : (
          <View style={[styles.staticContent, { paddingBottom: bottomPadding }]}>
            <View style={styles.inner}>{children}</View>
          </View>
        )}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
  },
  flex: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: Spacing.screenPadding,
    paddingTop: Spacing.lg,
    alignItems: 'center',
  },
  staticContent: {
    flex: 1,
    paddingHorizontal: Spacing.screenPadding,
    paddingTop: Spacing.lg,
    alignItems: 'center',
  },
  inner: {
    width: '100%',
    maxWidth: LayoutConstants.maxReadableWidth,
    gap: Spacing.sectionGap,
  },
});
