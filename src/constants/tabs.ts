import type { AndroidSymbol } from 'expo-symbols';
import type { SFSymbol } from 'sf-symbols-typescript';

export type AppTabConfig = {
  name: 'index' | 'finance' | 'tenants' | 'property' | 'settings';
  title: string;
  href: '/' | '/finance' | '/tenants' | '/property' | '/settings';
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
    href: '/',
    sfIcon: { default: 'house', selected: 'house.fill' },
    androidIcon: 'home',
  },
  {
    name: 'finance',
    title: 'Finance',
    href: '/finance',
    sfIcon: { default: 'wallet.bifold', selected: 'wallet.bifold.fill' },
    androidIcon: 'account_balance_wallet',
  },
  {
    name: 'tenants',
    title: 'Tenants',
    href: '/tenants',
    sfIcon: { default: 'person.2', selected: 'person.2.fill' },
    androidIcon: 'group',
  },
  {
    name: 'property',
    title: 'Property',
    href: '/property',
    sfIcon: { default: 'building.2', selected: 'building.2.fill' },
    androidIcon: 'apartment',
  },
  {
    name: 'settings',
    title: 'Settings',
    href: '/settings',
    sfIcon: { default: 'gearshape', selected: 'gearshape.fill' },
    androidIcon: 'settings',
  },
] as const;
