import {
  Tabs,
  TabList,
  TabSlot,
  TabTrigger,
  type TabListProps,
  type TabTriggerSlotProps,
} from 'expo-router/ui';
import {
  Building2,
  Home,
  Users,
  Wallet,
  type LucideIcon,
} from 'lucide-react-native';
import type { ComponentProps } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { APP_TABS, type AppTabConfig } from '@/constants/tabs';
import { Colors, MaxContentWidth } from '@/constants/theme';
import { usePropertySelection } from '@/context/property-context';
import type { StaffPermissionKey } from '@/types/home';

const TAB_ICONS: Record<AppTabConfig['name'], LucideIcon> = {
  index: Home,
  finance: Wallet,
  tenants: Users,
  property: Building2,
};

const TAB_PERMISSION_KEY: Partial<Record<AppTabConfig['name'], StaffPermissionKey>> = {
  finance: 'viewFinance',
  tenants: 'viewTenants',
  property: 'viewProperties',
};

export default function AppTabs() {
  const { activeStaffMembership, hasStaffPermission } = usePropertySelection();

  const visibleTabs = activeStaffMembership
    ? APP_TABS.filter((tab) => {
        const key = TAB_PERMISSION_KEY[tab.name];
        return key ? hasStaffPermission(key) : true;
      })
    : APP_TABS;

  return (
    <Tabs style={styles.root}>
      <TabSlot style={styles.slot} />
      <TabList asChild>
        <FloatingBottomTabBar>
          {visibleTabs.map((tab) => (
            <TabTrigger key={tab.name} name={tab.name} href={tab.href} asChild>
              <FloatingTabButton label={tab.title} Icon={TAB_ICONS[tab.name]} />
            </TabTrigger>
          ))}
        </FloatingBottomTabBar>
      </TabList>
    </Tabs>
  );
}

type FloatingTabButtonProps = Omit<TabTriggerSlotProps, 'ref' | 'children'> &
  Pick<ComponentProps<typeof Pressable>, 'ref'> & {
    label: string;
    Icon: LucideIcon;
  };

function FloatingTabButton({
  label,
  Icon,
  isFocused,
  ...props
}: FloatingTabButtonProps) {
  const active = Boolean(isFocused);
  const tintColor = active ? Colors.light.primary : Colors.light.textMuted;

  return (
    <Pressable
      {...props}
      accessibilityRole="tab"
      accessibilityState={{ selected: active }}
      accessibilityLabel={label}
      style={({ pressed }) => [styles.tabButton, pressed && styles.pressed]}>
      <Icon
        size={22}
        color={tintColor}
        strokeWidth={active ? 2.15 : 1.75}
      />
      <Text
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.85}
        style={[
          styles.label,
          { color: tintColor },
          active ? styles.labelActive : styles.labelInactive,
        ]}>
        {label}
      </Text>
    </Pressable>
  );
}

function FloatingBottomTabBar({ children, ...props }: TabListProps) {
  const insets = useSafeAreaInsets();
  const bottomOffset = Math.max(insets.bottom, 10) + 4;

  return (
    <View
      pointerEvents="box-none"
      style={[styles.floatingWrapper, { bottom: bottomOffset }]}>
      <View {...props} style={styles.floatingBar}>
        {children}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: Colors.light.background,
  },
  slot: {
    flex: 1,
  },
  floatingWrapper: {
    position: 'absolute',
    left: 14,
    right: 14,
    alignItems: 'center',
  },
  floatingBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    width: '100%',
    maxWidth: MaxContentWidth,
    minHeight: 68,
    backgroundColor: Colors.light.surface,
    borderRadius: 28,
    borderWidth: 1,
    borderColor: Colors.light.outline,
    paddingHorizontal: 10,
    paddingTop: 8,
    paddingBottom: 6,
    ...Platform.select({
      ios: {
        shadowColor: Colors.light.shadow,
        shadowOffset: { width: 0, height: 8 },
        shadowOpacity: 0.1,
        shadowRadius: 20,
      },
      android: {
        elevation: 10,
      },
      web: {
        boxShadow: '0 8px 24px rgba(15, 23, 42, 0.10)',
      },
    }),
  },
  tabButton: {
    flex: 1,
    minWidth: 0,
    minHeight: 52,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingHorizontal: 4,
  },
  label: {
    fontSize: 11.5,
    lineHeight: 15,
    textAlign: 'center',
  },
  labelActive: {
    fontWeight: '700',
  },
  labelInactive: {
    fontWeight: '500',
  },
  pressed: {
    opacity: 0.72,
  },
});
