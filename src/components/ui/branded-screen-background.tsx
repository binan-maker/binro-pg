import { useId } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

import { BrandedBackground } from '@/constants/theme';

type GradientIdProps = {
  /** Unique SVG gradient ID per screen so simultaneously mounted routes never collide. */
  gradientId: string;
};

/**
 * Solid translucent top safe-area tint covering the Android/iOS status bar area
 * with the exact BrandedBackground top colour and opacity (no top white strip).
 */
export function BrandedTopSafeAreaTint() {
  const insets = useSafeAreaInsets();
  if (insets.top <= 0) {
    return null;
  }

  return (
    <View
      pointerEvents="none"
      style={[
        styles.safeAreaTint,
        {
          height: insets.top,
          backgroundColor: BrandedBackground.color,
          opacity: BrandedBackground.topOpacity,
        },
      ]}
    />
  );
}

/**
 * Absolute-fill vertical gradient for fixed sticky headers (Home, Finance, Tenants, Property).
 * Fades from BrandedBackground.topOpacity down to BrandedBackground.joinOpacity so the
 * header connects seamlessly to BrandedBodyFade directly beneath it.
 */
export function BrandedHeaderGradient({ gradientId }: GradientIdProps) {
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <Svg width="100%" height="100%" preserveAspectRatio="none">
        <Defs>
          <LinearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
            <Stop
              offset="0"
              stopColor={BrandedBackground.color}
              stopOpacity={BrandedBackground.topOpacity}
            />
            <Stop
              offset="0.25"
              stopColor={BrandedBackground.color}
              stopOpacity={BrandedBackground.topOpacity * 0.8}
            />
            <Stop
              offset="0.5"
              stopColor={BrandedBackground.color}
              stopOpacity={BrandedBackground.topOpacity * 0.625}
            />
            <Stop
              offset="0.75"
              stopColor={BrandedBackground.color}
              stopOpacity={BrandedBackground.topOpacity * 0.475}
            />
            <Stop
              offset="1"
              stopColor={BrandedBackground.color}
              stopOpacity={BrandedBackground.joinOpacity}
            />
          </LinearGradient>
        </Defs>
        <Rect x="0" y="0" width="100%" height="100%" fill={`url(#${gradientId})`} />
      </Svg>
    </View>
  );
}

type BrandedBodyFadeProps = GradientIdProps & {
  height?: number;
};

/**
 * Smooth downward fade placed at top: 0 of scrollable content directly beneath a
 * BrandedHeaderGradient header. Continues from joinOpacity to 0 over pure white.
 */
export function BrandedBodyFade({
  gradientId,
  height = BrandedBackground.bodyFadeHeight,
}: BrandedBodyFadeProps) {
  return (
    <View style={[styles.bodyFade, { height }]} pointerEvents="none">
      <Svg width="100%" height="100%" preserveAspectRatio="none">
        <Defs>
          <LinearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
            <Stop
              offset="0"
              stopColor={BrandedBackground.color}
              stopOpacity={BrandedBackground.joinOpacity}
            />
            <Stop
              offset="0.25"
              stopColor={BrandedBackground.color}
              stopOpacity={BrandedBackground.joinOpacity * 0.68}
            />
            <Stop
              offset="0.5"
              stopColor={BrandedBackground.color}
              stopOpacity={BrandedBackground.joinOpacity * 0.4}
            />
            <Stop
              offset="0.75"
              stopColor={BrandedBackground.color}
              stopOpacity={BrandedBackground.joinOpacity * 0.17}
            />
            <Stop offset="1" stopColor={BrandedBackground.color} stopOpacity="0" />
          </LinearGradient>
        </Defs>
        <Rect x="0" y="0" width="100%" height="100%" fill={`url(#${gradientId})`} />
      </Svg>
    </View>
  );
}

type BrandedScrolledEdgeFadeProps = GradientIdProps & {
  height?: number;
};

/**
 * Subtle edge fade pinned at top: 0 of a ScrollView viewport while content is
 * actively scrolled underneath a sticky branded header.
 */
export function BrandedScrolledEdgeFade({
  gradientId,
  height = BrandedBackground.scrolledEdgeHeight,
}: BrandedScrolledEdgeFadeProps) {
  return (
    <View style={[styles.scrolledEdgeFade, { height }]} pointerEvents="none">
      <Svg width="100%" height="100%" preserveAspectRatio="none">
        <Defs>
          <LinearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
            <Stop
              offset="0"
              stopColor={BrandedBackground.color}
              stopOpacity={BrandedBackground.joinOpacity}
            />
            <Stop
              offset="0.5"
              stopColor={BrandedBackground.color}
              stopOpacity={BrandedBackground.joinOpacity * 0.35}
            />
            <Stop offset="1" stopColor={BrandedBackground.color} stopOpacity="0" />
          </LinearGradient>
        </Defs>
        <Rect x="0" y="0" width="100%" height="100%" fill={`url(#${gradientId})`} />
      </Svg>
    </View>
  );
}

type BrandedScreenBackgroundProps = GradientIdProps & {
  fadeHeight?: number;
};

/**
 * Reusable full-screen branded background backdrop for stack screens and subpages.
 * Place as the first child of a SafeAreaView whose backgroundColor is BrandedBackground.baseColor.
 * Extends continuously from behind the status bar through the header and smoothly fades to white.
 */
export function BrandedScreenBackground({
  gradientId,
  fadeHeight = BrandedBackground.screenFadeHeight,
}: BrandedScreenBackgroundProps) {
  const insets = useSafeAreaInsets();

  return (
    <>
      {insets.top > 0 ? (
        <View
          pointerEvents="none"
          style={[
            styles.safeAreaTint,
            {
              height: insets.top,
              backgroundColor: BrandedBackground.color,
              opacity: BrandedBackground.topOpacity,
            },
          ]}
        />
      ) : null}
      <View
        pointerEvents="none"
        style={[
          styles.screenGradient,
          {
            top: insets.top,
            height: fadeHeight,
          },
        ]}>
        <Svg width="100%" height="100%" preserveAspectRatio="none">
          <Defs>
            <LinearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
              <Stop
                offset="0"
                stopColor={BrandedBackground.color}
                stopOpacity={BrandedBackground.topOpacity}
              />
              <Stop
                offset="0.28"
                stopColor={BrandedBackground.color}
                stopOpacity={BrandedBackground.topOpacity * 0.72}
              />
              <Stop
                offset="0.56"
                stopColor={BrandedBackground.color}
                stopOpacity={BrandedBackground.topOpacity * 0.36}
              />
              <Stop
                offset="0.82"
                stopColor={BrandedBackground.color}
                stopOpacity={BrandedBackground.topOpacity * 0.1}
              />
              <Stop offset="1" stopColor={BrandedBackground.color} stopOpacity="0" />
            </LinearGradient>
          </Defs>
          <Rect x="0" y="0" width="100%" height="100%" fill={`url(#${gradientId})`} />
        </Svg>
      </View>
    </>
  );
}

type BrandedSheetBackgroundProps = {
  /** Optional unique SVG gradient ID; auto-generated via useId() when omitted. */
  gradientId?: string;
  fadeHeight?: number;
};

const DEFAULT_SHEET_FADE_HEIGHT = 200;

/**
 * Reusable top-to-white branded background backdrop for bottom sheets and modal sheets.
 * Place as the first child of the sheet container (with backgroundColor: BrandedBackground.baseColor
 * and overflow: 'hidden' so the gradient clips cleanly to the sheet's top rounded corners).
 */
export function BrandedSheetBackground({
  gradientId,
  fadeHeight = DEFAULT_SHEET_FADE_HEIGHT,
}: BrandedSheetBackgroundProps) {
  const reactId = useId();
  const resolvedId = gradientId ?? `brandedSheetBg_${reactId.replace(/[^a-zA-Z0-9_-]/g, '')}`;

  return (
    <View
      pointerEvents="none"
      style={[
        styles.sheetGradient,
        {
          height: fadeHeight,
        },
      ]}>
      <Svg width="100%" height="100%" preserveAspectRatio="none">
        <Defs>
          <LinearGradient id={resolvedId} x1="0" y1="0" x2="0" y2="1">
            <Stop
              offset="0"
              stopColor={BrandedBackground.color}
              stopOpacity={BrandedBackground.topOpacity}
            />
            <Stop
              offset="0.28"
              stopColor={BrandedBackground.color}
              stopOpacity={BrandedBackground.topOpacity * 0.72}
            />
            <Stop
              offset="0.56"
              stopColor={BrandedBackground.color}
              stopOpacity={BrandedBackground.topOpacity * 0.36}
            />
            <Stop
              offset="0.82"
              stopColor={BrandedBackground.color}
              stopOpacity={BrandedBackground.topOpacity * 0.1}
            />
            <Stop offset="1" stopColor={BrandedBackground.color} stopOpacity="0" />
          </LinearGradient>
        </Defs>
        <Rect x="0" y="0" width="100%" height="100%" fill={`url(#${resolvedId})`} />
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  safeAreaTint: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
  },
  screenGradient: {
    position: 'absolute',
    left: 0,
    right: 0,
  },
  sheetGradient: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
  },
  bodyFade: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
  },
  scrolledEdgeFade: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 5,
  },
});
