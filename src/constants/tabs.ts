import type { AndroidSymbol } from 'expo-symbols';
import type { SFSymbol } from 'sf-symbols-typescript';

export type AppTabConfig = {
  name: 'index' | 'finance' | 'tenants' | 'property';
  title: string;
  href: '/(tabs)' | '/(tabs)/finance' | '/(tabs)/tenants' | '/(tabs)/property';
  sfIcon: {
    default: SFSymbol;
    selected: SFSymbol;
  };
  androidIcon: AndroidSymbol;
};

export const APP_TABS: readonly AppTabConfig[] = [
  {
    name: 'index',
    title: 'Home',
    href: '/(tabs)',
    sfIcon: { default: 'house', selected: 'house.fill' },
    androidIcon: 'home',
  },
  {
    name: 'finance',
    title: 'Finance',
    href: '/(tabs)/finance',
    sfIcon: { default: 'wallet.bifold', selected: 'wallet.bifold.fill' },
    androidIcon: 'account_balance_wallet',
  },
  {
    name: 'tenants',
    title: 'Tenants',
    href: '/(tabs)/tenants',
    sfIcon: { default: 'person.2', selected: 'person.2.fill' },
    androidIcon: 'group',
  },
  {
    name: 'property',
    title: 'Property',
    href: '/(tabs)/property',
    sfIcon: { default: 'building.2', selected: 'building.2.fill' },
    androidIcon: 'apartment',
  },
] as const;
