import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  Modal,
  Pressable,
  StyleSheet,
  useWindowDimensions,
  View,
  type LayoutChangeEvent,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';

import { BrandedSheetBackground } from '@/components/ui/branded-screen-background';
import { BrandedBackground, Colors } from '@/constants/theme';

export const SHEET_OPEN_DURATION_MS = 240;
export const SHEET_CLOSE_DURATION_MS = 180;
export const SHEET_FADE_OPEN_DURATION_MS = 220;
export const SHEET_FADE_CLOSE_DURATION_MS = 180;
export const SHEET_FADE_TRANSLATE_Y = 16;
export const SHEET_OPEN_EASING = Easing.out(Easing.cubic);
export const SHEET_CLOSE_EASING = Easing.in(Easing.cubic);

export type SheetOverlayTransitionStyle = 'slide' | 'fade';

type UseSheetOverlayTransitionOptions = {
  visible: boolean;
  onDismiss?: () => void;
  openDurationMs?: number;
  closeDurationMs?: number;
};

/**
 * Coordinates mounting, backdrop opacity, and sheet transition progress so the
 * scrim fades smoothly in place while the sheet transitions independently.
 */
export function useSheetOverlayTransition({
  visible,
  onDismiss,
  openDurationMs = SHEET_OPEN_DURATION_MS,
  closeDurationMs = SHEET_CLOSE_DURATION_MS,
}: UseSheetOverlayTransitionOptions) {
  const [mounted, setMounted] = useState(visible);
  const progress = useSharedValue(visible ? 1 : 0);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onDismissRef = useRef(onDismiss);
  const wasMountedRef = useRef(visible);

  useEffect(() => {
    onDismissRef.current = onDismiss;
  }, [onDismiss]);

  useEffect(() => {
    wasMountedRef.current = mounted;
  }, [mounted]);

  useEffect(() => {
    if (visible) {
      if (closeTimerRef.current) {
        clearTimeout(closeTimerRef.current);
        closeTimerRef.current = null;
      }
      setMounted(true);
      progress.value = withTiming(1, {
        duration: openDurationMs,
        easing: SHEET_OPEN_EASING,
      });
      return;
    }

    if (!wasMountedRef.current) {
      progress.value = 0;
      return;
    }

    if (closeTimerRef.current) {
      return;
    }

    progress.value = withTiming(0, {
      duration: closeDurationMs,
      easing: SHEET_CLOSE_EASING,
    });

    closeTimerRef.current = setTimeout(() => {
      closeTimerRef.current = null;
      setMounted(false);
      onDismissRef.current?.();
    }, closeDurationMs);
  }, [visible, progress, openDurationMs, closeDurationMs]);

  useEffect(() => {
    return () => {
      if (closeTimerRef.current) {
        clearTimeout(closeTimerRef.current);
        closeTimerRef.current = null;
      }
    };
  }, []);

  return { mounted, progress };
}

type SheetOverlayBackdropProps = {
  progress: SharedValue<number>;
  onPress: () => void;
  accessibilityLabel: string;
};

/**
 * Stationary semi-transparent scrim that fades independently of sheet movement.
 */
export function SheetOverlayBackdrop({
  progress,
  onPress,
  accessibilityLabel,
}: SheetOverlayBackdropProps) {
  const backdropAnimatedStyle = useAnimatedStyle(() => ({
    opacity: progress.value,
  }));

  return (
    <Animated.View style={[styles.backdrop, backdropAnimatedStyle]}>
      <Pressable
        style={StyleSheet.absoluteFill}
        onPress={onPress}
        accessibilityLabel={accessibilityLabel}
      />
    </Animated.View>
  );
}

type SheetOverlayModalProps = {
  visible: boolean;
  onRequestClose: () => void;
  onBackdropPress?: () => void;
  onDismiss?: () => void;
  backdropAccessibilityLabel: string;
  sheetStyle: StyleProp<ViewStyle>;
  rootStyle?: StyleProp<ViewStyle>;
  statusBarTranslucent?: boolean;
  brandedBackground?: boolean;
  sheetBackgroundGradientId?: string;
  sheetFadeHeight?: number;
  transitionStyle?: SheetOverlayTransitionStyle;
  children: ReactNode;
};

/**
 * Shared bottom-sheet modal shell using a stationary fade scrim and an
 * independently animated sheet container with no competing native Modal animation.
 *
 * `transitionStyle="slide"` (default) slides from bottom; `transitionStyle="fade"`
 * fades smoothly in place with a subtle controlled settle.
 */
export function SheetOverlayModal({
  visible,
  onRequestClose,
  onBackdropPress,
  onDismiss,
  backdropAccessibilityLabel,
  sheetStyle,
  rootStyle,
  statusBarTranslucent = true,
  brandedBackground = true,
  sheetBackgroundGradientId,
  sheetFadeHeight,
  transitionStyle = 'slide',
  children,
}: SheetOverlayModalProps) {
  const { height: windowHeight } = useWindowDimensions();
  const isFade = transitionStyle === 'fade';
  const { mounted, progress } = useSheetOverlayTransition({
    visible,
    onDismiss,
    openDurationMs: isFade ? SHEET_FADE_OPEN_DURATION_MS : SHEET_OPEN_DURATION_MS,
    closeDurationMs: isFade ? SHEET_FADE_CLOSE_DURATION_MS : SHEET_CLOSE_DURATION_MS,
  });
  const slideDistance = useSharedValue(Math.max(320, Math.round(windowHeight * 0.6)));

  const handleSheetLayout = useCallback(
    (event: LayoutChangeEvent) => {
      if (isFade) return;
      const measuredHeight = event.nativeEvent.layout.height;
      if (measuredHeight > 0) {
        slideDistance.value = measuredHeight + 24;
      }
    },
    [isFade, slideDistance]
  );

  const handleRequestClose = useCallback(() => {
    if (!visible) return;
    onRequestClose();
  }, [visible, onRequestClose]);

  const handleBackdropPress = useCallback(() => {
    if (!visible) return;
    (onBackdropPress ?? onRequestClose)();
  }, [visible, onBackdropPress, onRequestClose]);

  const sheetAnimatedStyle = useAnimatedStyle(() => {
    if (isFade) {
      return {
        opacity: progress.value,
        transform: [{ translateY: (1 - progress.value) * SHEET_FADE_TRANSLATE_Y }],
      };
    }
    return {
      transform: [{ translateY: (1 - progress.value) * slideDistance.value }],
    };
  });

  if (!mounted) {
    return null;
  }

  return (
    <Modal
      visible={mounted}
      transparent
      animationType="none"
      statusBarTranslucent={statusBarTranslucent}
      onRequestClose={handleRequestClose}>
      <View
        style={[styles.root, rootStyle]}
        pointerEvents={visible ? 'auto' : 'none'}>
        <SheetOverlayBackdrop
          progress={progress}
          onPress={handleBackdropPress}
          accessibilityLabel={backdropAccessibilityLabel}
        />

        <Animated.View
          accessibilityViewIsModal
          needsOffscreenAlphaCompositing={isFade}
          onLayout={handleSheetLayout}
          style={[
            sheetStyle,
            brandedBackground && styles.sheetBrandedBase,
            sheetAnimatedStyle,
          ]}>
          {brandedBackground ? (
            <BrandedSheetBackground
              gradientId={sheetBackgroundGradientId}
              fadeHeight={sheetFadeHeight}
            />
          ) : null}
          {children}
        </Animated.View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  backdrop: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: Colors.light.scrim,
  },
  sheetBrandedBase: {
    backgroundColor: BrandedBackground.baseColor,
    overflow: 'hidden',
  },
});
