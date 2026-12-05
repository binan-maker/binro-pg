import Constants from 'expo-constants';

export interface PublicAppConfig {
  appName: string;
  productLabel: string;
  backendNotice: string;
  version: string;
  primaryPlatform: 'android';
}

export function getPublicAppConfig(): PublicAppConfig {
  return {
    appName: 'BinRo PG',
    productLabel: 'PG & Hostel Management · India (INR)',
    backendNotice: 'Backend configuration managed securely',
    version: Constants.expoConfig?.version ?? '1.0.0',
    primaryPlatform: 'android',
  };
}
