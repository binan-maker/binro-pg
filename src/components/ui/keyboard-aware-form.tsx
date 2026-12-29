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
} from 'react-native';

const EXTRA_TOP_PADDING = 56;
const EXTRA_BOTTOM_PADDING = 36;
const ANDROID_SCROLL_SETTLE_MS = 80;
const IOS_SCROLL_SETTLE_MS = 60;

export type FocusableInputRef = RefObject<ComponentRef<typeof TextInput> | null>;

export type AndroidKeyboardInsetInput = {
  keyboardHeight: number;
  baselineHeight: number;
  currentHeight: number;
  bottomSafeAreaInset: number;
};

/**
 * Computes the extra bottom padding needed on Android when the soft keyboard opens.
 * - On edge-to-edge Android (API 35+) where the window does not resize, applies the
 *   keyboard overlap minus any bottom safe-area inset already applied outside this view.
 * - On Android configurations where adjustResize already shrunk the window, subtracts
 *   the observed shrink so the form never gets double-padded.
 */
export function computeAndroidKeyboardInset(input: AndroidKeyboardInsetInput): number {
  const keyboardHeight = Math.max(0, input.keyboardHeight);
  if (keyboardHeight === 0) {
    return 0;
  }
  const windowShrink = Math.max(0, input.baselineHeight - input.currentHeight);
  const safeBottom = Math.max(0, input.bottomSafeAreaInset);
  return Math.max(0, Math.round(keyboardHeight - windowShrink - safeBottom));
}

type KeyboardAwareFormContextValue = {
  isKeyboardVisible: boolean;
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
 * - Uses native `padding` avoidance on iOS.
 * - Uses layout-measured overlap compensation on Android (safe with both edge-to-edge
 *   and `softwareKeyboardLayoutMode: "resize"` with zero double-padding).
 * - Automatically scrolls the active focused input into view above the keyboard.
 */
export function KeyboardAwareForm({
  children,
  bottomSafeAreaInset = 0,
  keyboardVerticalOffset = 0,
}: KeyboardAwareFormProps) {
  const [isKeyboardVisible, setIsKeyboardVisible] = useState(false);
  const [androidBottomInset, setAndroidBottomInset] = useState(0);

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

  useEffect(() => {
    bottomSafeAreaRef.current = bottomSafeAreaInset;
  }, [bottomSafeAreaInset]);

  const recomputeAndroidInset = useCallback(() => {
    if (Platform.OS !== 'android') {
      return;
    }
    if (!isKeyboardVisibleRef.current || keyboardHeightRef.current <= 0) {
      setAndroidBottomInset(0);
      return;
    }
    const nextInset = computeAndroidKeyboardInset({
      keyboardHeight: keyboardHeightRef.current,
      baselineHeight: baselineHeightRef.current,
      currentHeight: currentHeightRef.current,
      bottomSafeAreaInset: bottomSafeAreaRef.current,
    });
    setAndroidBottomInset(nextInset);
  }, []);

  const performScrollToInput = useCallback((inputRef: FocusableInputRef) => {
    if (Platform.OS === 'web') {
      return;
    }
    const scrollView = scrollViewRefHolder.current?.current;
    const input = inputRef.current;
    if (!scrollView || !input) {
      return;
    }

    scrollView.measureInWindow((_sx, scrollTop, _sw, scrollHeight) => {
      if (scrollHeight <= 0) {
        return;
      }
      input.measureInWindow((_ix, inputTop, _iw, inputHeight) => {
        const inputBottom = inputTop + inputHeight;
        const visibleTop = scrollTop + EXTRA_TOP_PADDING;
        const visibleBottom = scrollTop + scrollHeight - EXTRA_BOTTOM_PADDING;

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
          performScrollToInput(inputRef);
        });
      }, delay);
    },
    [performScrollToInput]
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
      recomputeAndroidInset();

      if (lastFocusedRef.current) {
        scheduleScrollToInput(lastFocusedRef.current);
      }
    });

    const hideSub = Keyboard.addListener(hideEvent, () => {
      isKeyboardVisibleRef.current = false;
      keyboardHeightRef.current = 0;
      setIsKeyboardVisible(false);
      setAndroidBottomInset(0);
    });

    return () => {
      showSub.remove();
      hideSub.remove();
      if (scrollTimerRef.current) {
        clearTimeout(scrollTimerRef.current);
      }
    };
  }, [recomputeAndroidInset, scheduleScrollToInput]);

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

      recomputeAndroidInset();
      if (lastFocusedRef.current) {
        scheduleScrollToInput(lastFocusedRef.current);
      }
    },
    [recomputeAndroidInset, scheduleScrollToInput]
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
      androidBottomInset,
      registerScrollView,
      handleScroll,
      scrollInputIntoView,
      clearFocusedInput,
    }),
    [
      isKeyboardVisible,
      androidBottomInset,
      registerScrollView,
      handleScroll,
      scrollInputIntoView,
      clearFocusedInput,
    ]
  );

  const content = (
    <View
      onLayout={handleContainerLayout}
      style={[
        styles.container,
        Platform.OS === 'android' && androidBottomInset > 0
          ? { paddingBottom: androidBottomInset }
          : null,
      ]}>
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
 * Automatically scrolls registered inputs above the keyboard when focused.
 */
export function KeyboardAwareScrollView({
  children,
  onScroll,
  scrollViewRef: externalRef,
  keyboardShouldPersistTaps = 'handled',
  keyboardDismissMode = 'none',
  scrollEventThrottle = 16,
  showsVerticalScrollIndicator = false,
  ...rest
}: KeyboardAwareScrollViewProps) {
  const internalRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const scrollViewRef = externalRef ?? internalRef;
  const { registerScrollView, handleScroll } = useKeyboardAwareForm();

  useEffect(() => {
    registerScrollView(scrollViewRef);
  }, [registerScrollView, scrollViewRef]);

  return (
    <ScrollView
      ref={scrollViewRef}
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

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  container: {
    flex: 1,
  },
});
