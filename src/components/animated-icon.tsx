import { Image } from 'expo-image';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect, useRef, useState } from 'react';
import { Dimensions, StyleSheet, View } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  Keyframe,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import { ThreeDotLoader } from '@/components/ui/three-dot-loader';
import { BrandedBackground } from '@/constants/theme';
import {
  trackSplashScreenHidden,
  trackSplashScreenShown,
} from '@/lib/launch-analytics';

const INITIAL_SCALE_FACTOR = Dimensions.get('screen').height / 90;
const DURATION = 600;
const MAX_SPLASH_HOLD_MS = 5000;

let hasSplashCompleted = false;

export function AnimatedSplashOverlay({
  readyToDismiss = true,
}: {
  readyToDismiss?: boolean;
}) {
  const [nativeHidden, setNativeHidden] = useState(hasSplashCompleted);
  const [timedOut, setTimedOut] = useState(false);
  const [animate, setAnimate] = useState(false);
  const [visible, setVisible] = useState(!hasSplashCompleted);
  const hideRequestedRef = useRef(hasSplashCompleted);
  const overlayOpacity = useSharedValue(1);

  useEffect(() => {
    if (hasSplashCompleted) return;
    trackSplashScreenShown();
  }, []);

  useEffect(() => {
    if (hasSplashCompleted || animate || readyToDismiss) return;
    const timer = setTimeout(() => {
      setTimedOut(true);
    }, MAX_SPLASH_HOLD_MS);
    return () => clearTimeout(timer);
  }, [animate, readyToDismiss]);

  useEffect(() => {
    if (hasSplashCompleted || animate || !nativeHidden) return;
    if (!readyToDismiss && !timedOut) return;
    trackSplashScreenHidden();
    setAnimate(true);
  }, [animate, nativeHidden, readyToDismiss, timedOut]);

  useEffect(() => {
    if (!animate || !visible) return;
    overlayOpacity.value = withTiming(0, {
      duration: DURATION,
      easing: Easing.out(Easing.cubic),
    });
    const unmountTimer = setTimeout(() => {
      hasSplashCompleted = true;
      setVisible(false);
    }, DURATION + 80);
    return () => {
      clearTimeout(unmountTimer);
      cancelAnimation(overlayOpacity);
    };
  }, [animate, overlayOpacity, visible]);

  const fadeStyle = useAnimatedStyle(() => ({
    opacity: overlayOpacity.value,
  }));

  if (!visible || hasSplashCompleted) return null;

  return (
    <Animated.View
      pointerEvents={animate ? 'none' : 'auto'}
      onLayout={() => {
        if (hideRequestedRef.current) return;
        hideRequestedRef.current = true;
        SplashScreen.hideAsync().finally(() => {
          setNativeHidden(true);
        });
      }}
      style={[styles.splashOverlay, fadeStyle]}>
      <ThreeDotLoader />
    </Animated.View>
  );
}

const keyframe = new Keyframe({
  0: {
    transform: [{ scale: INITIAL_SCALE_FACTOR }],
  },
  100: {
    transform: [{ scale: 1 }],
    easing: Easing.elastic(0.7),
  },
});

const logoKeyframe = new Keyframe({
  0: {
    transform: [{ scale: 1.3 }],
    opacity: 0,
  },
  40: {
    transform: [{ scale: 1.3 }],
    opacity: 0,
    easing: Easing.elastic(0.7),
  },
  100: {
    opacity: 1,
    transform: [{ scale: 1 }],
    easing: Easing.elastic(0.7),
  },
});

const glowKeyframe = new Keyframe({
  0: {
    transform: [{ rotateZ: '0deg' }],
  },
  100: {
    transform: [{ rotateZ: '7200deg' }],
  },
});

export function AnimatedIcon() {
  return (
    <View style={styles.iconContainer}>
      <Animated.View entering={glowKeyframe.duration(60 * 1000 * 4)} style={styles.glow}>
        <Image style={styles.glow} source={require('../../assets/images/logo-glow.png')} />
      </Animated.View>

      <Animated.View entering={keyframe.duration(DURATION)} style={styles.background} />
      <Animated.View style={styles.imageContainer} entering={logoKeyframe.duration(DURATION)}>
        <Image style={styles.image} source={require('../../assets/images/expo-logo.png')} />
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  imageContainer: {
    justifyContent: 'center',
    alignItems: 'center',
  },
  glow: {
    width: 201,
    height: 201,
    position: 'absolute',
  },
  iconContainer: {
    justifyContent: 'center',
    alignItems: 'center',
    width: 128,
    height: 128,
    zIndex: 100,
  },
  image: {
    width: 76,
    height: 71,
  },
  background: {
    borderRadius: 40,
    experimental_backgroundImage: `linear-gradient(180deg, #3974E8, #2563EB)`,
    width: 128,
    height: 128,
    position: 'absolute',
  },
  splashOverlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: BrandedBackground.baseColor,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 1000,
  },
});
