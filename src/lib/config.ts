import Constants from 'expo-constants';

export interface PublicAppConfig {
  appName: string;
  stageLabel: string;
  version: string;
  backendStatus: 'not_connected';
  primaryPlatform: 'android';
}

export function getPublicAppConfig(): PublicAppConfig {
  return {
    appName: 'BinRo PG',
    stageLabel: 'Stage 01 · Product Foundation',
    version: Constants.expoConfig?.version ?? '1.0.0',
    backendStatus: 'not_connected',
    primaryPlatform: 'android',
  };
}
