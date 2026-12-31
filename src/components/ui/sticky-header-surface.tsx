import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import {
  BrandedHeaderGradient,
  BrandedScrolledEdgeFade,
} from '@/components/ui/branded-screen-background';
import { BrandedBackground, MaxContentWidth, Spacing } from '@/constants/theme';

/** Base canvas colour shared beneath the branded translucent top header. */
export const STICKY_HEADER_TOP_COLOR = BrandedBackground.baseColor;

type StickyHeaderSurfaceProps = {
  children: ReactNode;
  /** Unique SVG gradient ID per screen so mounted tabs never collide. */
  gradientId: string;
  paddingBottom?: number;
  gap?: number;
};

/**
 * Fixed top header surface rendered above a screen's ScrollView.
 * Uses the exact BinRo PG Home Page branded translucent gradient fading seamlessly
 * into BrandedBodyFade placed inside the scrollable content below.
 */
export function StickyHeaderSurface({
  children,
  gradientId,
  paddingBottom = 14,
  gap = 10,
}: StickyHeaderSurfaceProps) {
  return (
    <View style={styles.headerWrapper}>
      <BrandedHeaderGradient gradientId={gradientId} />
      <View style={[styles.headerInner, { paddingBottom, gap }]}>{children}</View>
    </View>
  );
}

type StickyHeaderBottomFadeProps = {
  /** Unique SVG gradient ID per screen so mounted tabs never collide. */
  fadeId: string;
  /** Optional subtle height for the soft fading transition attached to the header's bottom edge. */
  height?: number;
  /** Show the subtle translucent edge fade while content is actively scrolled beneath the header. */
  isScrolled?: boolean;
};

/**
 * Non-interactive fading edge apron placed at top: 0 of the scrollable container
 * directly beneath StickyHeaderSurface while content is scrolled.
 */
export function StickyHeaderBottomFade({
  fadeId,
  height = BrandedBackground.scrolledEdgeHeight,
  isScrolled = false,
}: StickyHeaderBottomFadeProps) {
  if (!isScrolled) {
    return null;
  }
  return <BrandedScrolledEdgeFade gradientId={fadeId} height={height} />;
}

const styles = StyleSheet.create({
  headerWrapper: {
    width: '100%',
    alignItems: 'center',
    paddingHorizontal: Spacing.three,
    backgroundColor: BrandedBackground.baseColor,
    zIndex: 10,
  },
  headerInner: {
    width: '100%',
    maxWidth: MaxContentWidth,
  },
});
