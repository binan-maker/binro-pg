import { Image } from 'expo-image';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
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

import classes from './animated-icon.module.css';
const DURATION = 300;
const SPLASH_DURATION = 600;
const MAX_SPLASH_HOLD_MS = 5000;

let hasSplashCompleted = false;

export function AnimatedSplashOverlay({
  readyToDismiss = true,
}: {
  readyToDismiss?: boolean;
}) {
  const [timedOut, setTimedOut] = useState(false);
  const [animate, setAnimate] = useState(false);
  const [visible, setVisible] = useState(!hasSplashCompleted);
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
    if (hasSplashCompleted || animate) return;
    if (!readyToDismiss && !timedOut) return;
    trackSplashScreenHidden();
    setAnimate(true);
  }, [animate, readyToDismiss, timedOut]);

  useEffect(() => {
    if (!animate || !visible) return;
    overlayOpacity.value = withTiming(0, {
      duration: SPLASH_DURATION,
      easing: Easing.out(Easing.cubic),
    });
    const unmountTimer = setTimeout(() => {
      hasSplashCompleted = true;
      setVisible(false);
    }, SPLASH_DURATION + 80);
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
      style={[styles.splashOverlay, fadeStyle]}>
      <ThreeDotLoader />
    </Animated.View>
  );
}

const keyframe = new Keyframe({
  0: {
    transform: [{ scale: 0 }],
  },
  60: {
    transform: [{ scale: 1.2 }],
    easing: Easing.elastic(1.2),
  },
  100: {
    transform: [{ scale: 1 }],
    easing: Easing.elastic(1.2),
  },
});

const logoKeyframe = new Keyframe({
  0: {
    opacity: 0,
  },
  60: {
    transform: [{ scale: 1.2 }],
    opacity: 0,
    easing: Easing.elastic(1.2),
  },
  100: {
    transform: [{ scale: 1 }],
    opacity: 1,
    easing: Easing.elastic(1.2),
  },
});

const glowKeyframe = new Keyframe({
  0: {
    transform: [{ rotateZ: '-180deg' }, { scale: 0.8 }],
    opacity: 0,
  },
  [DURATION / 1000]: {
    transform: [{ rotateZ: '0deg' }, { scale: 1 }],
    opacity: 1,
    easing: Easing.elastic(0.7),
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

      <Animated.View style={styles.background} entering={keyframe.duration(DURATION)}>
        <div className={classes.expoLogoBackground} />
      </Animated.View>

      <Animated.View style={styles.imageContainer} entering={logoKeyframe.duration(DURATION)}>
        <Image style={styles.image} source={require('../../assets/images/expo-logo.png')} />
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    width: '100%',
    zIndex: 1000,
    position: 'absolute',
    top: 128 / 2 + 138,
  },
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
  },
  image: {
    position: 'absolute',
    width: 76,
    height: 71,
  },
  background: {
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
