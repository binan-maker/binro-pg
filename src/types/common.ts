export type UserRole = 'owner' | 'warden';

export type RentCycle = 'monthly' | 'daily';

export type SemanticTone = 'neutral' | 'info' | 'success' | 'warning' | 'error';

export type AsyncUiState = 'idle' | 'loading' | 'empty' | 'error' | 'ready';

export interface AppDisplayError {
  title: string;
  message: string;
  code?: string;
}

export interface PlannedCapabilityItem {
  id: string;
  title: string;
  description: string;
  ownerOnly?: boolean;
}
