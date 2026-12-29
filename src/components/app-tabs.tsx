import { NativeTabs } from 'expo-router/native-tabs';

import { APP_TABS } from '@/constants/tabs';
import { Colors } from '@/constants/theme';

export default function AppTabs() {
  const colors = Colors.light;

  return (
    <NativeTabs
      backgroundColor={colors.surface}
      disableIndicator
      indicatorColor="transparent"
      rippleColor="transparent"
      tintColor={colors.primary}
      labelVisibilityMode="labeled"
      iconColor={{
        default: colors.textSecondary,
        selected: colors.primary,
      }}
      labelStyle={{
        default: { color: colors.textSecondary, fontWeight: '500', fontSize: 12 },
        selected: { color: colors.primary, fontWeight: '600', fontSize: 12 },
      }}>
      {APP_TABS.map((tab) => (
        <NativeTabs.Trigger key={tab.name} name={tab.name}>
          <NativeTabs.Trigger.Label>{tab.title}</NativeTabs.Trigger.Label>
          <NativeTabs.Trigger.Icon sf={tab.sfIcon} md={tab.androidIcon} />
        </NativeTabs.Trigger>
      ))}
    </NativeTabs>
  );
}
