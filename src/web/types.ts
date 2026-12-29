export type MainTab = 'home' | 'finance' | 'tenants' | 'property';

export type SettingsPageId =
  | 'edit-profile'
  | 'business-profile'
  | 'due-payment-settings'
  | 'agreement-management'
  | 'rules-and-templates'
  | 'security-and-activity'
  | 'general';

export type GeneralSettingsPageId =
  | 'help'
  | 'about-us'
  | 'contact-us'
  | 'privacy-policy'
  | 'help-and-support'
  | 'terms-and-conditions';

export type AppRoute =
  | { name: 'home' }
  | { name: 'finance' }
  | { name: 'finance-add-due' }
  | { name: 'finance-record-payment' }
  | { name: 'finance-add-expense' }
  | { name: 'tenants' }
  | { name: 'tenants-add'; propertyId?: string; roomId?: string }
  | { name: 'property' }
  | { name: 'property-add-room' }
  | { name: 'property-room-detail'; roomId: string }
  | { name: 'property-edit-room'; roomId: string }
  | { name: 'settings' }
  | { name: 'settings-page'; page: SettingsPageId }
  | { name: 'settings-general-page'; page: GeneralSettingsPageId };

export function getActiveTabForRoute(route: AppRoute): MainTab | null {
  switch (route.name) {
    case 'home':
      return 'home';
    case 'finance':
    case 'finance-add-due':
    case 'finance-record-payment':
    case 'finance-add-expense':
      return 'finance';
    case 'tenants':
    case 'tenants-add':
      return 'tenants';
    case 'property':
    case 'property-add-room':
    case 'property-room-detail':
    case 'property-edit-room':
      return 'property';
    case 'settings':
    case 'settings-page':
    case 'settings-general-page':
      return null;
  }
}

export function isSubRoute(route: AppRoute): boolean {
  return (
    route.name !== 'home' &&
    route.name !== 'finance' &&
    route.name !== 'tenants' &&
    route.name !== 'property'
  );
}
