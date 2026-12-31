import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentRef,
  type ReactNode,
  type RefObject,
} from 'react';
import {
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
  type LayoutChangeEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type ScrollViewProps,
  type TextInputProps,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

const EXTRA_TOP_PADDING = 56;
const EXTRA_BOTTOM_PADDING = 36;
const SCROLL_KEYBOARD_CLEARANCE = 24;
const ANDROID_SCROLL_SETTLE_MS = 80;
const IOS_SCROLL_SETTLE_MS = 60;

export type FocusableInputRef = RefObject<ComponentRef<typeof TextInput> | null>;

export type AndroidKeyboardInsetInput = {
  keyboardHeight: number;
  baselineHeight: number;
  currentHeight: number;
  bottomSafeAreaInset: number;
  /**
   * Optional system navigation bar bottom inset (from useSafeAreaInsets).
   * On RN Android 0.88+, `keyboardDidShow` reports `imeInsets.bottom - barInsets.bottom`,
   * so when a container extends behind the navigation bar (`bottomSafeAreaInset === 0`)
   * the remaining navigation bar height must be included to match the full overlap.
   */
  navBarInset?: number;
};

/**
 * Computes the keyboard overlap extending upward from the bottom edge of a
 * `KeyboardAwareForm` container on Android.
 * - Subtracts any observed window shrink (e.g. legacy `adjustResize` in Expo Go)
 *   so scroll padding is never double-applied.
 * - Accounts for `navBarInset - bottomSafeAreaInset` when the container renders
 *   behind the system navigation bar on modern RN Android.
 */
export function computeAndroidKeyboardInset(input: AndroidKeyboardInsetInput): number {
  const keyboardHeight = Math.max(0, input.keyboardHeight);
  if (keyboardHeight === 0) {
    return 0;
  }
  const windowShrink = Math.max(0, input.baselineHeight - input.currentHeight);
  const safeBottom = Math.max(0, input.bottomSafeAreaInset);
  const navBarInset = Math.max(0, input.navBarInset ?? 0);
  const unappliedNavBar = Math.max(0, navBarInset - safeBottom);
  return Math.max(0, Math.round(keyboardHeight + unappliedNavBar - windowShrink));
}

/**
 * Computes how many dp of the ScrollView viewport are covered by the Android
 * soft keyboard after accounting for any fixed footer rendered below the ScrollView.
 */
export function computeAndroidScrollCoverage(
  keyboardOverlap: number,
  footerAndBelowHeight: number
): number {
  if (keyboardOverlap <= 0) {
    return 0;
  }
  return Math.max(0, Math.round(keyboardOverlap - Math.max(0, footerAndBelowHeight)));
}

type KeyboardAwareFormContextValue = {
  isKeyboardVisible: boolean;
  /**
   * Extra bottom overlap (in dp) covered by the Android keyboard inside the
   * registered ScrollView. Applied inside `KeyboardAwareScrollView`'s
   * `contentContainerStyle` instead of padding the outer container, so fixed
   * bottom action bars stay anchored in place.
   */
  androidBottomInset: number;
  registerScrollView: (ref: RefObject<ComponentRef<typeof ScrollView> | null>) => void;
  handleScroll: (event: NativeSyntheticEvent<NativeScrollEvent>) => void;
  scrollInputIntoView: (inputRef: FocusableInputRef) => void;
  clearFocusedInput: (inputRef?: FocusableInputRef) => void;
};

const KeyboardAwareFormContext = createContext<KeyboardAwareFormContextValue | null>(null);

type KeyboardAwareFormProps = {
  children: ReactNode;
  /**
   * Bottom safe-area inset already applied ABOVE/OUTSIDE this container
   * (e.g., pass `insets.bottom` if wrapped in `SafeAreaView` with the `bottom` edge;
   * pass `0` if the screen manages `insets.bottom` inside this container).
   */
  bottomSafeAreaInset?: number;
  /**
   * Optional vertical offset for iOS KeyboardAvoidingView when rendered beneath a header.
   */
  keyboardVerticalOffset?: number;
};

/**
 * Reusable keyboard-aware container for BinRo PG forms.
 * - On Android: NEVER pads the outer container around sticky bottom action bars,
 *   keeping Back/Next/Submit/Save buttons anchored at the bottom while the
 *   keyboard overlays them. Instead, measures how much of the inner ScrollView
 *   is covered by the keyboard, applies that spacing inside the ScrollView's
 *   content, and scrolls focused inputs above the keyboard.
 * - On iOS: Uses native `padding` avoidance.
 */
export function KeyboardAwareForm({
  children,
  bottomSafeAreaInset = 0,
  keyboardVerticalOffset = 0,
}: KeyboardAwareFormProps) {
  const insets = useSafeAreaInsets();
  const [isKeyboardVisible, setIsKeyboardVisible] = useState(false);
  const [androidScrollInset, setAndroidScrollInset] = useState(0);

  const containerRef = useRef<ComponentRef<typeof View>>(null);
  const scrollViewRefHolder = useRef<RefObject<ComponentRef<typeof ScrollView> | null> | null>(
    null
  );
  const scrollOffsetYRef = useRef(0);
  const lastFocusedRef = useRef<FocusableInputRef | null>(null);
  const scrollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const baselineHeightRef = useRef(0);
  const currentHeightRef = useRef(0);
  const keyboardHeightRef = useRef(0);
  const isKeyboardVisibleRef = useRef(false);
  const bottomSafeAreaRef = useRef(bottomSafeAreaInset);
  const navBarInsetRef = useRef(insets.bottom);
  const androidScrollInsetRef = useRef(0);

  useEffect(() => {
    bottomSafeAreaRef.current = bottomSafeAreaInset;
  }, [bottomSafeAreaInset]);

  useEffect(() => {
    navBarInsetRef.current = insets.bottom;
  }, [insets.bottom]);

  const measureAndroidScrollCoverage = useCallback(
    (onMeasured?: (coveredHeight: number) => void) => {
      if (Platform.OS !== 'android') {
        onMeasured?.(0);
        return;
      }
      if (!isKeyboardVisibleRef.current || keyboardHeightRef.current <= 0) {
        androidScrollInsetRef.current = 0;
        setAndroidScrollInset(0);
        onMeasured?.(0);
        return;
      }

      const keyboardOverlap = computeAndroidKeyboardInset({
        keyboardHeight: keyboardHeightRef.current,
        baselineHeight: baselineHeightRef.current,
        currentHeight: currentHeightRef.current,
        bottomSafeAreaInset: bottomSafeAreaRef.current,
        navBarInset: navBarInsetRef.current,
      });

      if (keyboardOverlap <= 0) {
        androidScrollInsetRef.current = 0;
        setAndroidScrollInset(0);
        onMeasured?.(0);
        return;
      }

      const container = containerRef.current;
      const scrollView = scrollViewRefHolder.current?.current;
      if (!container || !scrollView) {
        androidScrollInsetRef.current = keyboardOverlap;
        setAndroidScrollInset(keyboardOverlap);
        onMeasured?.(keyboardOverlap);
        return;
      }

      container.measureInWindow((_cx, containerTop, _cw, containerHeight) => {
        if (containerHeight <= 0) {
          androidScrollInsetRef.current = keyboardOverlap;
          setAndroidScrollInset(keyboardOverlap);
          onMeasured?.(keyboardOverlap);
          return;
        }
        const containerBottom = containerTop + containerHeight;
        scrollView.measureInWindow((_sx, scrollTop, _sw, scrollHeight) => {
          if (scrollHeight <= 0) {
            androidScrollInsetRef.current = keyboardOverlap;
            setAndroidScrollInset(keyboardOverlap);
            onMeasured?.(keyboardOverlap);
            return;
          }
          const scrollBottom = scrollTop + scrollHeight;
          const footerAndBelow = Math.max(0, containerBottom - scrollBottom);
          const nextCovered = computeAndroidScrollCoverage(keyboardOverlap, footerAndBelow);
          androidScrollInsetRef.current = nextCovered;
          setAndroidScrollInset(nextCovered);
          onMeasured?.(nextCovered);
        });
      });
    },
    []
  );

  const performScrollToInput = useCallback((inputRef: FocusableInputRef, coveredOverride?: number) => {
    if (Platform.OS === 'web') {
      return;
    }
    const scrollView = scrollViewRefHolder.current?.current;
    const input = inputRef.current;
    if (!scrollView || !input) {
      return;
    }

    const coveredBottom =
      Platform.OS === 'android'
        ? Math.max(0, coveredOverride ?? androidScrollInsetRef.current)
        : 0;

    scrollView.measureInWindow((_sx, scrollTop, _sw, scrollHeight) => {
      if (scrollHeight <= 0) {
        return;
      }
      input.measureInWindow((_ix, inputTop, _iw, inputHeight) => {
        const inputBottom = inputTop + inputHeight;
        const visibleTop = scrollTop + EXTRA_TOP_PADDING;
        const visibleBottom = scrollTop + scrollHeight - coveredBottom - EXTRA_BOTTOM_PADDING;

        if (inputBottom > visibleBottom) {
          const delta = inputBottom - visibleBottom;
          scrollView.scrollTo({
            y: Math.max(0, scrollOffsetYRef.current + delta),
            animated: true,
          });
        } else if (inputTop < visibleTop) {
          const delta = visibleTop - inputTop;
          scrollView.scrollTo({
            y: Math.max(0, scrollOffsetYRef.current - delta),
            animated: true,
          });
        }
      });
    });
  }, []);

  const scheduleScrollToInput = useCallback(
    (inputRef: FocusableInputRef) => {
      if (Platform.OS === 'web') {
        return;
      }
      if (scrollTimerRef.current) {
        clearTimeout(scrollTimerRef.current);
      }
      const delay = Platform.OS === 'android' ? ANDROID_SCROLL_SETTLE_MS : IOS_SCROLL_SETTLE_MS;
      scrollTimerRef.current = setTimeout(() => {
        requestAnimationFrame(() => {
          if (Platform.OS === 'android') {
            measureAndroidScrollCoverage((covered) => {
              requestAnimationFrame(() => {
                performScrollToInput(inputRef, covered);
              });
            });
          } else {
            performScrollToInput(inputRef);
          }
        });
      }, delay);
    },
    [measureAndroidScrollCoverage, performScrollToInput]
  );

  useEffect(() => {
    if (Platform.OS === 'web') {
      return;
    }

    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';

    const showSub = Keyboard.addListener(showEvent, (event) => {
      isKeyboardVisibleRef.current = true;
      keyboardHeightRef.current = event.endCoordinates?.height ?? 0;
      setIsKeyboardVisible(true);
      measureAndroidScrollCoverage();

      if (lastFocusedRef.current) {
        scheduleScrollToInput(lastFocusedRef.current);
      }
    });

    const hideSub = Keyboard.addListener(hideEvent, () => {
      isKeyboardVisibleRef.current = false;
      keyboardHeightRef.current = 0;
      androidScrollInsetRef.current = 0;
      setIsKeyboardVisible(false);
      setAndroidScrollInset(0);
    });

    return () => {
      showSub.remove();
      hideSub.remove();
      if (scrollTimerRef.current) {
        clearTimeout(scrollTimerRef.current);
      }
    };
  }, [measureAndroidScrollCoverage, scheduleScrollToInput]);

  const handleContainerLayout = useCallback(
    (event: LayoutChangeEvent) => {
      const nextHeight = event.nativeEvent.layout.height;
      if (nextHeight <= 0) {
        return;
      }
      currentHeightRef.current = nextHeight;

      if (!isKeyboardVisibleRef.current) {
        baselineHeightRef.current = nextHeight;
        return;
      }

      measureAndroidScrollCoverage();
      if (lastFocusedRef.current) {
        scheduleScrollToInput(lastFocusedRef.current);
      }
    },
    [measureAndroidScrollCoverage, scheduleScrollToInput]
  );

  const registerScrollView = useCallback(
    (ref: RefObject<ComponentRef<typeof ScrollView> | null>) => {
      scrollViewRefHolder.current = ref;
    },
    []
  );

  const handleScroll = useCallback((event: NativeSyntheticEvent<NativeScrollEvent>) => {
    scrollOffsetYRef.current = event.nativeEvent.contentOffset.y;
  }, []);

  const scrollInputIntoView = useCallback(
    (inputRef: FocusableInputRef) => {
      lastFocusedRef.current = inputRef;
      if (isKeyboardVisibleRef.current) {
        scheduleScrollToInput(inputRef);
      }
    },
    [scheduleScrollToInput]
  );

  const clearFocusedInput = useCallback((inputRef?: FocusableInputRef) => {
    if (!inputRef || lastFocusedRef.current === inputRef) {
      lastFocusedRef.current = null;
    }
  }, []);

  const contextValue = useMemo<KeyboardAwareFormContextValue>(
    () => ({
      isKeyboardVisible,
      androidBottomInset: androidScrollInset,
      registerScrollView,
      handleScroll,
      scrollInputIntoView,
      clearFocusedInput,
    }),
    [
      isKeyboardVisible,
      androidScrollInset,
      registerScrollView,
      handleScroll,
      scrollInputIntoView,
      clearFocusedInput,
    ]
  );

  const content = (
    <View ref={containerRef} onLayout={handleContainerLayout} style={styles.container}>
      {children}
    </View>
  );

  return (
    <KeyboardAwareFormContext.Provider value={contextValue}>
      {Platform.OS === 'ios' ? (
        <KeyboardAvoidingView
          style={styles.flex}
          behavior="padding"
          keyboardVerticalOffset={keyboardVerticalOffset}>
          {content}
        </KeyboardAvoidingView>
      ) : (
        content
      )}
    </KeyboardAwareFormContext.Provider>
  );
}

/**
 * Hook for accessing keyboard state and scroll-into-view helpers inside a `KeyboardAwareForm`.
 */
export function useKeyboardAwareForm(): KeyboardAwareFormContextValue {
  const ctx = useContext(KeyboardAwareFormContext);
  if (!ctx) {
    throw new Error('useKeyboardAwareForm must be used within a KeyboardAwareForm');
  }
  return ctx;
}

type KeyboardAwareScrollViewProps = ScrollViewProps & {
  scrollViewRef?: RefObject<ComponentRef<typeof ScrollView> | null>;
};

/**
 * ScrollView pre-wired with BinRo PG's keyboard-aware scroll tracking and tap handling.
 * On Android, expands inner `contentContainerStyle.paddingBottom` while the keyboard
 * covers the ScrollView so users can scroll any input above the keyboard without
 * moving sticky bottom action buttons upward.
 */
export function KeyboardAwareScrollView({
  children,
  onScroll,
  contentContainerStyle,
  scrollViewRef: externalRef,
  keyboardShouldPersistTaps = 'handled',
  keyboardDismissMode = 'none',
  scrollEventThrottle = 16,
  showsVerticalScrollIndicator = false,
  ...rest
}: KeyboardAwareScrollViewProps) {
  const internalRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const scrollViewRef = externalRef ?? internalRef;
  const { androidBottomInset, registerScrollView, handleScroll } = useKeyboardAwareForm();

  useEffect(() => {
    registerScrollView(scrollViewRef);
  }, [registerScrollView, scrollViewRef]);

  const resolvedContentStyle = useMemo(() => {
    if (Platform.OS !== 'android' || androidBottomInset <= 0) {
      return contentContainerStyle;
    }
    const flattened = StyleSheet.flatten(contentContainerStyle);
    const basePaddingBottom =
      typeof flattened?.paddingBottom === 'number'
        ? flattened.paddingBottom
        : typeof flattened?.paddingVertical === 'number'
          ? flattened.paddingVertical
          : typeof flattened?.padding === 'number'
            ? flattened.padding
            : 0;
    const nextPaddingBottom = Math.max(
      basePaddingBottom,
      androidBottomInset + SCROLL_KEYBOARD_CLEARANCE
    );
    return [contentContainerStyle, { paddingBottom: nextPaddingBottom }];
  }, [androidBottomInset, contentContainerStyle]);

  return (
    <ScrollView
      ref={scrollViewRef}
      contentContainerStyle={resolvedContentStyle}
      keyboardShouldPersistTaps={keyboardShouldPersistTaps}
      keyboardDismissMode={keyboardDismissMode}
      scrollEventThrottle={scrollEventThrottle}
      showsVerticalScrollIndicator={showsVerticalScrollIndicator}
      onScroll={(event) => {
        handleScroll(event);
        onScroll?.(event);
      }}
      {...rest}>
      {children}
    </ScrollView>
  );
}

/**
 * TextInput pre-wired with `KeyboardAwareForm`'s scroll-into-view registration.
 * Keeps active inputs visible above the Android keyboard without shifting sticky
 * bottom action buttons.
 */
export function KeyboardAwareTextInput({ onFocus, onBlur, ...props }: TextInputProps) {
  const inputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const { scrollInputIntoView, clearFocusedInput } = useKeyboardAwareForm();

  return (
    <TextInput
      ref={inputRef}
      onFocus={(event) => {
        scrollInputIntoView(inputRef);
        onFocus?.(event);
      }}
      onBlur={(event) => {
        clearFocusedInput(inputRef);
        onBlur?.(event);
      }}
      {...props}
    />
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  container: {
    flex: 1,
  },
});
