export {
  HomeProvider,
  type HomeProviderProps,
  resolveSingletonHomeClient,
} from './HomeContext';
export {
  HomeContext,
  HomeProviderBase,
  type HomeContextValue,
  type HomeProviderBaseProps,
  useHome,
  useOptionalHome,
} from './home-context-core';
export {
  createHomeController,
  createInitialHomeSnapshot,
  type HomeController,
  type HomeControllerOptions,
} from './home-controller';
export {
  INITIAL_HOME_METRICS,
  buildHomeOperationalAlerts,
  computeHomeAgreementWorkflowCounts,
  computeHomeDashboardData,
  computeHomeDepositMetrics,
  computeHomeOccupancyAndResidents,
  computeHomeRentAndPaymentMetrics,
  formatMonthYearLabelFromIso,
} from './metrics';
export { fetchHomePropertyDataset } from './repository';
export { createHomeDbClientFromSupabase } from './supabase-client-adapter';
export { FoundationOverviewCard } from './FoundationOverviewCard';
export {
  resolveFoundationOverviewMetrics,
  type FoundationOverviewMetrics,
} from './overview-metrics';
export type * from './types';
