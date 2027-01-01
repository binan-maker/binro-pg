import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';

import { Colors } from '@/constants/theme';

const DOT_SIZE = 10;
const DOT_GAP = 8;
const BOUNCE_HEIGHT = 7;
const RISE_MS = 260;
const FALL_MS = 260;
const REST_MS = 440;
const STAGGER_MS = 160;
const DOT_INDICES = [0, 1, 2] as const;

function BouncingDot({ delayMs }: { delayMs: number }) {
  const progress = useSharedValue(0);

  useEffect(() => {
    progress.value = withDelay(
      delayMs,
      withRepeat(
        withSequence(
          withTiming(1, {
            duration: RISE_MS,
            easing: Easing.out(Easing.cubic),
          }),
          withTiming(0, {
            duration: FALL_MS,
            easing: Easing.in(Easing.cubic),
          }),
          withTiming(0, {
            duration: REST_MS,
          }),
        ),
        -1,
        false,
      ),
    );

    return () => {
      cancelAnimation(progress);
    };
  }, [delayMs, progress]);

  const animatedStyle = useAnimatedStyle(() => ({
    opacity: 0.45 + 0.55 * progress.value,
    transform: [
      { translateY: -BOUNCE_HEIGHT * progress.value },
      { scale: 1 + 0.08 * progress.value },
    ],
  }));

  return <Animated.View style={[styles.dot, animatedStyle]} />;
}

export function ThreeDotLoader() {
  return (
    <View
      pointerEvents="none"
      accessibilityRole="progressbar"
      accessibilityLabel="Loading"
      style={styles.container}>
      {DOT_INDICES.map((index) => (
        <BouncingDot key={index} delayMs={index * STAGGER_MS} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: DOT_GAP,
    height: 24,
  },
  dot: {
    width: DOT_SIZE,
    height: DOT_SIZE,
    borderRadius: DOT_SIZE / 2,
    backgroundColor: Colors.light.primary,
  },
});
