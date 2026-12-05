import { Href } from 'expo-router';

export const APP_ROUTES = {
  HOME: '/' as Href,
  ROOMS: '/rooms' as Href,
  TENANTS: '/tenants' as Href,
  PAYMENTS: '/payments' as Href,
  REPORTS: '/reports' as Href,
  STAFF: '/staff' as Href,
  SETTINGS: '/settings' as Href,
  SIGN_IN: '/sign-in' as Href,
  OWNER_ONBOARDING: '/onboarding' as Href,
  NO_ACCESS: '/no-access' as Href,
  LOADING: '/loading' as Href,
  INVITE: '/invite' as Href,
  RENT_PREVIEW: '/rent-preview' as Href,
} as const;
