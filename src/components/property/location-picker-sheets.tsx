import { X } from 'lucide-react-native';
import {
  memo,
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentRef,
  type ReactNode,
} from 'react';
import {
  FlatList,
  Keyboard,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BrandedSheetBackground } from '@/components/ui/branded-screen-background';
import {
  SHEET_CLOSE_DURATION_MS,
  SHEET_CLOSE_EASING,
  SHEET_OPEN_DURATION_MS,
  SHEET_OPEN_EASING,
} from '@/components/ui/sheet-overlay-modal';
import { BrandedBackground, Colors, Spacing } from '@/constants/theme';
import {
  OTHER_CITY_LABEL,
  searchCitiesForState,
  searchIndianStates,
  type LocationState,
} from '@/lib/locations';

const ROW_HEIGHT = 52;
const INITIAL_VISIBLE_ROWS = 12;
const BATCH_ROWS = 10;
const BATCH_PERIOD_MS = 40;
const LIST_WINDOW_SIZE = 5;

const getStateKey = (item: LocationState) => item.code;
const getCityKey = (item: string) => item;
const getLocationItemLayout = (
  _data: ArrayLike<unknown> | null | undefined,
  index: number
) => ({
  length: ROW_HEIGHT,
  offset: ROW_HEIGHT * index,
  index,
});

const RadioIndicator = memo(function RadioIndicator({ selected }: { selected: boolean }) {
  return (
    <View style={[styles.radioOuter, selected && styles.radioOuterSelected]}>
      {selected ? <View style={styles.radioInner} /> : null}
    </View>
  );
});

type StateRowProps = {
  item: LocationState;
  selected: boolean;
  onPress: (item: LocationState) => void;
};

const StateRow = memo(function StateRow({ item, selected, onPress }: StateRowProps) {
  const handlePress = useCallback(() => {
    onPress(item);
  }, [item, onPress]);

  return (
    <Pressable
      onPress={handlePress}
      accessibilityRole="radio"
      accessibilityState={{ checked: selected }}
      accessibilityLabel={item.name}
      style={({ pressed }) => [
        styles.row,
        selected && styles.rowSelected,
        pressed && styles.rowPressed,
      ]}>
      <Text
        style={[styles.rowText, selected && styles.rowTextSelected]}
        numberOfLines={2}>
        {item.name}
      </Text>
      <RadioIndicator selected={selected} />
    </Pressable>
  );
});

type CityRowProps = {
  cityName: string;
  selected: boolean;
  onPress: (cityName: string) => void;
};

const CityRow = memo(function CityRow({ cityName, selected, onPress }: CityRowProps) {
  const handlePress = useCallback(() => {
    onPress(cityName);
  }, [cityName, onPress]);

  return (
    <Pressable
      onPress={handlePress}
      accessibilityRole="radio"
      accessibilityState={{ checked: selected }}
      accessibilityLabel={cityName}
      style={({ pressed }) => [
        styles.row,
        selected && styles.rowSelected,
        pressed && styles.rowPressed,
      ]}>
      <Text
        style={[styles.rowText, selected && styles.rowTextSelected]}
        numberOfLines={2}>
        {cityName}
      </Text>
      <RadioIndicator selected={selected} />
    </Pressable>
  );
});

type LocationSheetShellProps = {
  title: string;
  subtitle?: string;
  searchPlaceholder: string;
  searchQuery: string;
  onChangeSearchQuery: (value: string) => void;
  onClose: () => void;
  isKeyboardVisible: boolean;
  sheetHeight: number;
  progress: { value: number };
  closing: boolean;
  children: ReactNode;
};

function LocationSheetShell({
  title,
  subtitle,
  searchPlaceholder,
  searchQuery,
  onChangeSearchQuery,
  onClose,
  isKeyboardVisible,
  sheetHeight,
  progress,
  closing,
  children,
}: LocationSheetShellProps) {
  const insets = useSafeAreaInsets();
  const searchInputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const topSafePadding = Math.max(insets.top + Spacing.two, Spacing.three);

  const backdropAnimatedStyle = useAnimatedStyle(() => ({
    opacity: progress.value,
  }));

  const sheetAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: (1 - progress.value) * sheetHeight }],
  }));

  const handleClearSearch = useCallback(() => {
    onChangeSearchQuery('');
  }, [onChangeSearchQuery]);

  return (
    <View
      pointerEvents={closing ? 'none' : 'auto'}
      style={[styles.overlayRoot, { paddingTop: topSafePadding }]}>
      <Animated.View style={[styles.backdrop, backdropAnimatedStyle]}>
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={onClose}
          accessibilityLabel={`Close ${title} sheet`}
        />
      </Animated.View>

      <Animated.View
        accessibilityViewIsModal
        style={[
          styles.sheet,
          sheetAnimatedStyle,
          {
            height: sheetHeight,
            maxHeight: '100%',
            paddingBottom: isKeyboardVisible ? 0 : Math.max(insets.bottom, Spacing.two),
          },
        ]}>
        <BrandedSheetBackground />
        <View style={styles.handle} />

        <View style={styles.header}>
          <View style={styles.headerTitleWrap}>
            <Text style={styles.title} accessibilityRole="header" numberOfLines={1}>
              {title}
            </Text>
            {subtitle ? (
              <Text style={styles.subtitle} numberOfLines={1}>
                {subtitle}
              </Text>
            ) : null}
          </View>

          <Pressable
            onPress={onClose}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel={`Close ${title}`}
            style={({ pressed }) => [styles.closeButton, pressed && styles.pressed]}>
            <X size={18} color={Colors.light.text} strokeWidth={2} />
          </Pressable>
        </View>

        <View style={styles.searchContainer}>
          <View style={styles.searchField}>
            <TextInput
              ref={searchInputRef}
              value={searchQuery}
              onChangeText={onChangeSearchQuery}
              placeholder={searchPlaceholder}
              placeholderTextColor={Colors.light.textMuted}
              autoCorrect={false}
              autoCapitalize="words"
              returnKeyType="search"
              clearButtonMode="never"
              accessibilityLabel={searchPlaceholder}
              style={styles.searchInput}
            />
            {searchQuery.length > 0 ? (
              <Pressable
                onPress={handleClearSearch}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel={`Clear ${title} search`}
                style={({ pressed }) => [styles.clearButton, pressed && styles.pressed]}>
                <X size={14} color={Colors.light.textSecondary} strokeWidth={2.2} />
              </Pressable>
            ) : null}
          </View>
        </View>

        <View style={styles.listWrap}>{children}</View>
      </Animated.View>
    </View>
  );
}

function useSheetSlideAnimation(isKeyboardVisible: boolean) {
  const { height: windowHeight } = useWindowDimensions();
  const sheetHeight = Math.round(windowHeight * 0.84);
  const progress = useSharedValue(0);
  const [closing, setClosing] = useState(false);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isKeyboardVisibleRef = useRef(isKeyboardVisible);

  useEffect(() => {
    isKeyboardVisibleRef.current = isKeyboardVisible;
  }, [isKeyboardVisible]);

  useEffect(() => {
    progress.value = closing
      ? withTiming(0, {
          duration: SHEET_CLOSE_DURATION_MS,
          easing: SHEET_CLOSE_EASING,
        })
      : withTiming(1, {
          duration: SHEET_OPEN_DURATION_MS,
          easing: SHEET_OPEN_EASING,
        });
  }, [closing, progress]);

  useEffect(() => {
    return () => {
      if (closeTimerRef.current) {
        clearTimeout(closeTimerRef.current);
        closeTimerRef.current = null;
      }
    };
  }, []);

  const animateClose = useCallback((onFinished: () => void) => {
    if (closeTimerRef.current) {
      return;
    }
    if (isKeyboardVisibleRef.current) {
      Keyboard.dismiss();
    }
    setClosing(true);
    closeTimerRef.current = setTimeout(() => {
      closeTimerRef.current = null;
      onFinished();
    }, SHEET_CLOSE_DURATION_MS);
  }, []);

  return { sheetHeight, progress, closing, animateClose };
}

export type StateSelectionSheetProps = {
  visible: boolean;
  selectedStateCode: string;
  isKeyboardVisible: boolean;
  onSelectState: (state: LocationState) => void;
  onClose: () => void;
};

export const StateSelectionSheet = memo(function StateSelectionSheet({
  visible,
  selectedStateCode,
  isKeyboardVisible,
  onSelectState,
  onClose,
}: StateSelectionSheetProps) {
  if (!visible) {
    return null;
  }

  return (
    <StateSelectionSheetBody
      selectedStateCode={selectedStateCode}
      isKeyboardVisible={isKeyboardVisible}
      onSelectState={onSelectState}
      onClose={onClose}
    />
  );
});

function StateSelectionSheetBody({
  selectedStateCode,
  isKeyboardVisible,
  onSelectState,
  onClose,
}: Omit<StateSelectionSheetProps, 'visible'>) {
  const [searchQuery, setSearchQuery] = useState('');
  const deferredQuery = useDeferredValue(searchQuery);
  const insets = useSafeAreaInsets();
  const { sheetHeight, progress, closing, animateClose } =
    useSheetSlideAnimation(isKeyboardVisible);

  const filteredStates = useMemo(
    () => searchIndianStates(deferredQuery),
    [deferredQuery]
  );

  const handleClose = useCallback(() => {
    animateClose(onClose);
  }, [animateClose, onClose]);

  const handleSelect = useCallback(
    (item: LocationState) => {
      animateClose(() => {
        onSelectState(item);
      });
    },
    [animateClose, onSelectState]
  );

  const renderItem = useCallback(
    ({ item }: { item: LocationState }) => (
      <StateRow
        item={item}
        selected={item.code === selectedStateCode}
        onPress={handleSelect}
      />
    ),
    [selectedStateCode, handleSelect]
  );

  const listContentStyle = useMemo(
    () => ({
      flexGrow: 1,
      paddingBottom: isKeyboardVisible
        ? Spacing.three
        : Math.max(insets.bottom, Spacing.three),
    }),
    [isKeyboardVisible, insets.bottom]
  );

  const emptyComponent = useMemo(
    () => (
      <View style={styles.emptyState}>
        <Text style={styles.emptyTitle}>No states found</Text>
        <Text style={styles.emptySubtitle}>
          Try a different state or Union Territory name.
        </Text>
      </View>
    ),
    []
  );

  return (
    <LocationSheetShell
      title="Select State"
      searchPlaceholder="Search states"
      searchQuery={searchQuery}
      onChangeSearchQuery={setSearchQuery}
      onClose={handleClose}
      isKeyboardVisible={isKeyboardVisible}
      sheetHeight={sheetHeight}
      progress={progress}
      closing={closing}>
      <FlatList
        data={filteredStates}
        keyExtractor={getStateKey}
        extraData={selectedStateCode}
        renderItem={renderItem}
        getItemLayout={getLocationItemLayout}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        showsVerticalScrollIndicator
        initialNumToRender={INITIAL_VISIBLE_ROWS}
        maxToRenderPerBatch={BATCH_ROWS}
        updateCellsBatchingPeriod={BATCH_PERIOD_MS}
        windowSize={LIST_WINDOW_SIZE}
        removeClippedSubviews={Platform.OS === 'android'}
        contentContainerStyle={listContentStyle}
        ListEmptyComponent={emptyComponent}
      />
    </LocationSheetShell>
  );
}

export type CitySelectionSheetProps = {
  visible: boolean;
  selectedState: LocationState | null;
  selectedCity: string;
  isCustomCity: boolean;
  isKeyboardVisible: boolean;
  onSelectCity: (cityName: string) => void;
  onSelectOtherCity: () => void;
  onClose: () => void;
};

export const CitySelectionSheet = memo(function CitySelectionSheet({
  visible,
  selectedState,
  selectedCity,
  isCustomCity,
  isKeyboardVisible,
  onSelectCity,
  onSelectOtherCity,
  onClose,
}: CitySelectionSheetProps) {
  if (!visible || !selectedState) {
    return null;
  }

  return (
    <CitySelectionSheetBody
      selectedState={selectedState}
      selectedCity={selectedCity}
      isCustomCity={isCustomCity}
      isKeyboardVisible={isKeyboardVisible}
      onSelectCity={onSelectCity}
      onSelectOtherCity={onSelectOtherCity}
      onClose={onClose}
    />
  );
});

function CitySelectionSheetBody({
  selectedState,
  selectedCity,
  isCustomCity,
  isKeyboardVisible,
  onSelectCity,
  onSelectOtherCity,
  onClose,
}: Omit<CitySelectionSheetProps, 'visible' | 'selectedState'> & {
  selectedState: LocationState;
}) {
  const [searchQuery, setSearchQuery] = useState('');
  const deferredQuery = useDeferredValue(searchQuery);
  const insets = useSafeAreaInsets();
  const { sheetHeight, progress, closing, animateClose } =
    useSheetSlideAnimation(isKeyboardVisible);

  const filteredCities = useMemo(
    () => searchCitiesForState(selectedState.code, deferredQuery),
    [selectedState.code, deferredQuery]
  );

  const selectionKey = isCustomCity ? '__OTHER__' : selectedCity;

  const handleClose = useCallback(() => {
    animateClose(onClose);
  }, [animateClose, onClose]);

  const handleSelectCity = useCallback(
    (cityName: string) => {
      animateClose(() => {
        onSelectCity(cityName);
      });
    },
    [animateClose, onSelectCity]
  );

  const handleSelectOther = useCallback(() => {
    animateClose(onSelectOtherCity);
  }, [animateClose, onSelectOtherCity]);

  const renderItem = useCallback(
    ({ item }: { item: string }) => (
      <CityRow
        cityName={item}
        selected={!isCustomCity && item === selectedCity}
        onPress={handleSelectCity}
      />
    ),
    [isCustomCity, selectedCity, handleSelectCity]
  );

  const listContentStyle = useMemo(
    () => ({
      flexGrow: 1,
      paddingBottom: isKeyboardVisible
        ? Spacing.three
        : Math.max(insets.bottom, Spacing.three),
    }),
    [isKeyboardVisible, insets.bottom]
  );

  const emptyComponent = useMemo(
    () => (
      <View style={styles.emptyState}>
        <Text style={styles.emptyTitle}>No cities found</Text>
        <Text style={styles.emptySubtitle}>
          No matching city in {selectedState.name}. Choose Other below to enter it manually.
        </Text>
      </View>
    ),
    [selectedState.name]
  );

  const footerComponent = useMemo(
    () => (
      <Pressable
        onPress={handleSelectOther}
        accessibilityRole="radio"
        accessibilityState={{ checked: isCustomCity }}
        accessibilityLabel={`${OTHER_CITY_LABEL}, enter city or town manually`}
        style={({ pressed }) => [
          styles.otherRow,
          isCustomCity && styles.rowSelected,
          pressed && styles.rowPressed,
        ]}>
        <View style={styles.otherTextWrap}>
          <Text style={[styles.otherTitle, isCustomCity && styles.rowTextSelected]}>
            {OTHER_CITY_LABEL}
          </Text>
          <Text style={styles.otherSubtitle}>Enter a city or town name manually</Text>
        </View>
        <RadioIndicator selected={isCustomCity} />
      </Pressable>
    ),
    [handleSelectOther, isCustomCity]
  );

  return (
    <LocationSheetShell
      title="Select City"
      subtitle={selectedState.name}
      searchPlaceholder="Search cities"
      searchQuery={searchQuery}
      onChangeSearchQuery={setSearchQuery}
      onClose={handleClose}
      isKeyboardVisible={isKeyboardVisible}
      sheetHeight={sheetHeight}
      progress={progress}
      closing={closing}>
      <FlatList
        data={filteredCities}
        keyExtractor={getCityKey}
        extraData={selectionKey}
        renderItem={renderItem}
        getItemLayout={getLocationItemLayout}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        showsVerticalScrollIndicator
        initialNumToRender={INITIAL_VISIBLE_ROWS}
        maxToRenderPerBatch={BATCH_ROWS}
        updateCellsBatchingPeriod={BATCH_PERIOD_MS}
        windowSize={LIST_WINDOW_SIZE}
        removeClippedSubviews={Platform.OS === 'android'}
        contentContainerStyle={listContentStyle}
        ListEmptyComponent={emptyComponent}
        ListFooterComponent={footerComponent}
      />
    </LocationSheetShell>
  );
}

const styles = StyleSheet.create({
  overlayRoot: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    justifyContent: 'flex-end',
    alignItems: 'center',
    zIndex: 20,
  },
  backdrop: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: Colors.light.scrim,
  },
  sheet: {
    width: '100%',
    maxWidth: 520,
    flexShrink: 1,
    backgroundColor: BrandedBackground.baseColor,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    overflow: 'hidden',
  },
  handle: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: Colors.light.borderStrong,
    marginTop: 10,
    marginBottom: 8,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingHorizontal: 20,
    paddingTop: 4,
    paddingBottom: 12,
  },
  headerTitleWrap: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  title: {
    fontSize: 18,
    lineHeight: 24,
    fontWeight: '600',
    color: Colors.light.text,
  },
  subtitle: {
    fontSize: 12.5,
    lineHeight: 17,
    fontWeight: '400',
    color: Colors.light.textSecondary,
  },
  closeButton: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: Colors.light.backgroundElement,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  searchContainer: {
    paddingHorizontal: 20,
    paddingBottom: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: Colors.light.border,
  },
  searchField: {
    minHeight: 44,
    borderRadius: 12,
    backgroundColor: Colors.light.backgroundElement,
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: 14,
    paddingRight: 10,
    gap: 8,
  },
  searchInput: {
    flex: 1,
    minWidth: 0,
    fontSize: 15,
    lineHeight: 20,
    color: Colors.light.text,
    paddingVertical: 10,
  },
  clearButton: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: Colors.light.border,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  listWrap: {
    flex: 1,
    minHeight: 0,
  },
  row: {
    height: ROW_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 14,
    paddingHorizontal: 20,
    backgroundColor: 'transparent',
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: Colors.light.border,
  },
  rowSelected: {
    backgroundColor: Colors.light.primaryMuted,
  },
  rowPressed: {
    backgroundColor: Colors.light.background,
  },
  rowText: {
    flex: 1,
    minWidth: 0,
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '400',
    color: Colors.light.text,
  },
  rowTextSelected: {
    color: Colors.light.primary,
    fontWeight: '600',
  },
  radioOuter: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: Colors.light.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  radioOuterSelected: {
    borderWidth: 1.75,
    borderColor: Colors.light.primary,
  },
  radioInner: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: Colors.light.primary,
  },
  emptyState: {
    paddingHorizontal: 24,
    paddingVertical: 28,
    alignItems: 'center',
    gap: 4,
  },
  emptyTitle: {
    fontSize: 15,
    lineHeight: 21,
    fontWeight: '600',
    color: Colors.light.text,
    textAlign: 'center',
  },
  emptySubtitle: {
    fontSize: 13,
    lineHeight: 19,
    color: Colors.light.textSecondary,
    textAlign: 'center',
  },
  otherRow: {
    minHeight: 58,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 14,
    paddingHorizontal: 20,
    paddingVertical: 12,
    backgroundColor: 'transparent',
  },
  otherTextWrap: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  otherTitle: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '600',
    color: Colors.light.primary,
  },
  otherSubtitle: {
    fontSize: 12.5,
    lineHeight: 17,
    color: Colors.light.textSecondary,
  },
  pressed: {
    opacity: 0.72,
  },
});
