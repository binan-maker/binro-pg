import {
  type ComponentRef,
  type ReactElement,
  type ReactNode,
  type RefObject,
} from 'react';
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
import { useResponsiveLayout } from '@/hooks/use-responsive-layout';
import { useTheme } from '@/hooks/use-theme';

export interface ScreenContainerProps {
  children: ReactNode;
  header?: ReactNode;
  footer?: ReactNode;
  scrollable?: boolean;
  centered?: boolean;
  maxWidth?: number;
  edges?: Edge[];
  hasBottomTabBar?: boolean;
  refreshControl?: ReactElement<RefreshControlProps>;
  scrollViewRef?: RefObject<ComponentRef<typeof ScrollView> | null>;
}

export function ScreenContainer({
  children,
  header,
  footer,
  scrollable = true,
  centered = false,
  maxWidth,
  edges = ['top', 'left', 'right'],
  hasBottomTabBar = false,
  refreshControl,
  scrollViewRef,
}: ScreenContainerProps) {
  const { colors } = useTheme();
  const layout = useResponsiveLayout();

  const effectiveEdges: Edge[] =
    footer && !hasBottomTabBar && !edges.includes('bottom')
      ? [...edges, 'bottom']
      : edges;

  const resolvedMaxWidth = maxWidth ?? layout.contentMaxWidth;
  const bottomPadding = footer
    ? Spacing.lg
    : hasBottomTabBar
      ? Spacing.xxl
      : Spacing.xxxl;
  const topPadding = layout.isCompactHeight ? Spacing.md : Spacing.lg;

  return (
    <SafeAreaView
      edges={effectiveEdges}
      style={[styles.safeArea, { backgroundColor: colors.background }]}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        {header}
        {scrollable ? (
          <ScrollView
            ref={scrollViewRef}
            style={styles.flex}
            contentContainerStyle={[
              styles.scrollContent,
              {
                paddingHorizontal: layout.horizontalPadding,
                paddingTop: topPadding,
                paddingBottom: bottomPadding,
                justifyContent:
                  centered && !layout.isCompactHeight ? 'center' : 'flex-start',
              },
            ]}
            refreshControl={refreshControl}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            automaticallyAdjustKeyboardInsets
            showsVerticalScrollIndicator={false}>
            <View
              style={[
                styles.inner,
                {
                  maxWidth: resolvedMaxWidth,
                  gap: layout.sectionGap,
                },
              ]}>
              {children}
            </View>
          </ScrollView>
        ) : (
          <View
            style={[
              styles.staticContent,
              {
                paddingHorizontal: layout.horizontalPadding,
                paddingTop: topPadding,
                paddingBottom: bottomPadding,
              },
            ]}>
            <View
              style={[
                styles.inner,
                {
                  maxWidth: resolvedMaxWidth,
                  gap: layout.sectionGap,
                },
              ]}>
              {children}
            </View>
          </View>
        )}

        {footer ? (
          <View
            style={[
              styles.footerContainer,
              {
                backgroundColor: colors.surface,
                borderTopColor: colors.border,
                paddingHorizontal: layout.horizontalPadding,
              },
            ]}>
            <View style={[styles.footerInner, { maxWidth: resolvedMaxWidth }]}>
              {footer}
            </View>
          </View>
        ) : null}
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
    flexGrow: 1,
    alignItems: 'center',
  },
  staticContent: {
    flex: 1,
    alignItems: 'center',
  },
  inner: {
    width: '100%',
  },
  footerContainer: {
    borderTopWidth: LayoutConstants.borderWidth,
    paddingTop: Spacing.md,
    paddingBottom: Spacing.md,
    alignItems: 'center',
  },
  footerInner: {
    width: '100%',
  },
});
