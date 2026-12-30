import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

import { Colors, MaxContentWidth, Spacing } from '@/constants/theme';

/**
 * Refined, softer slate-blue header palette derived from BinRo PG's #2563EB / #EAF2FF
 * brand tones. Intentionally lower saturation so headers feel calm and cohesive.
 */
export const STICKY_HEADER_TOP_COLOR = '#E6EEFA';
const STICKY_HEADER_MID_COLOR = '#EDF3FC';
const STICKY_HEADER_LOW_COLOR = '#F2F6FC';
const STICKY_HEADER_FADE_START = '#EEF3FB';

type StickyHeaderSurfaceProps = {
  children: ReactNode;
  /** Unique SVG gradient ID per screen so mounted tabs never collide. */
  gradientId: string;
  paddingBottom?: number;
  gap?: number;
};

/**
 * Fixed top header surface rendered above a screen's ScrollView.
 * Transitions smoothly from the softer status-bar tint into the app canvas colour.
 */
export function StickyHeaderSurface({
  children,
  gradientId,
  paddingBottom = 14,
  gap = 10,
}: StickyHeaderSurfaceProps) {
  return (
    <View style={styles.headerWrapper}>
      <View style={StyleSheet.absoluteFill} pointerEvents="none">
        <Svg width="100%" height="100%" preserveAspectRatio="none">
          <Defs>
            <LinearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={STICKY_HEADER_TOP_COLOR} stopOpacity="1" />
              <Stop offset="0.46" stopColor={STICKY_HEADER_MID_COLOR} stopOpacity="1" />
              <Stop offset="0.82" stopColor={STICKY_HEADER_LOW_COLOR} stopOpacity="1" />
              <Stop offset="1" stopColor={Colors.light.background} stopOpacity="1" />
            </LinearGradient>
          </Defs>
          <Rect x="0" y="0" width="100%" height="100%" fill={`url(#${gradientId})`} />
        </Svg>
      </View>

      <View style={[styles.headerInner, { paddingBottom, gap }]}>{children}</View>
    </View>
  );
}

type StickyHeaderBottomFadeProps = {
  /** Unique SVG gradient ID per screen so mounted tabs never collide. */
  fadeId: string;
  /** Optional subtle height for the soft fading transition attached to the header's bottom edge. */
  height?: number;
  /** Slightly deepen the fade while content is actively scrolled beneath the header. */
  isScrolled?: boolean;
};

/**
 * Non-interactive fading gradient apron placed at top: 0 of the scrollable container
 * directly beneath StickyHeaderSurface (no negative offsets, so Android never clips it).
 */
export function StickyHeaderBottomFade({
  fadeId,
  height = 18,
  isScrolled = false,
}: StickyHeaderBottomFadeProps) {
  return (
    <View style={[styles.bottomFade, { height }]} pointerEvents="none">
      <Svg width="100%" height="100%" preserveAspectRatio="none">
        <Defs>
          <LinearGradient id={fadeId} x1="0" y1="0" x2="0" y2="1">
            <Stop
              offset="0"
              stopColor={isScrolled ? STICKY_HEADER_FADE_START : Colors.light.background}
              stopOpacity={isScrolled ? '0.96' : '0.78'}
            />
            <Stop
              offset="0.38"
              stopColor={Colors.light.background}
              stopOpacity={isScrolled ? '0.72' : '0.42'}
            />
            <Stop
              offset="0.72"
              stopColor={Colors.light.background}
              stopOpacity={isScrolled ? '0.28' : '0.14'}
            />
            <Stop offset="1" stopColor={Colors.light.background} stopOpacity="0" />
          </LinearGradient>
        </Defs>
        <Rect x="0" y="0" width="100%" height="100%" fill={`url(#${fadeId})`} />
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  headerWrapper: {
    width: '100%',
    alignItems: 'center',
    paddingHorizontal: Spacing.three,
    backgroundColor: Colors.light.background,
    zIndex: 10,
  },
  headerInner: {
    width: '100%',
    maxWidth: MaxContentWidth,
  },
  bottomFade: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 5,
  },
});
