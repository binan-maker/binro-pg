export {
  AccessContext,
  AccessProvider,
  resolveSingletonAccessClient,
  useAccess,
  usePermissions,
  type AccessProviderProps,
} from './AccessContext';
export {
  AccessProviderBase,
  type AccessProviderBaseProps,
} from './access-context-core';
export {
  PropertySwitcherCard,
  type PropertySwitcherCardProps,
} from './PropertySwitcherCard';
export {
  createAccessController,
  type AccessAuthState,
  type AccessController,
  type AccessControllerOptions,
} from './access-controller';
export {
  AccessQueryError,
  AccessResolutionError,
  classifyAndMapAccessError,
  isRetryableAccessError,
  summarizeAccessErrorForDiagnostics,
  type AccessErrorDiagnostics,
  type ClassifiedAccessError,
} from './errors';
export {
  NO_ACCESS_PERMISSIONS,
  resolveAccessPermissions,
} from './permissions';
export { fetchAuthorizedProperties } from './repository';
export {
  evaluateRouteNavigation,
  resolveRouteAccessGuards,
  type AppRouteIdentifier,
  type RouteAccessGuards,
  type RoutingSnapshotInput,
} from './route-guards';
export { useRouteGuards } from './useRouteGuards';
export {
  attachPropertyInvalidationSubscriber,
  createCoalescedPropertyRefresh,
  createPropertyInvalidationBus,
  getSharedPropertyInvalidationBus,
  type CoalescedPropertyRefresh,
  type PropertyInvalidationBus,
  type PropertyInvalidationDomain,
  type PropertyInvalidationEvent,
  type PropertyInvalidationPublishInput,
  type PropertyInvalidationReason,
  type PropertyInvalidationSource,
} from './property-invalidation';
export {
  usePropertyInvalidation,
  type UsePropertyInvalidationOptions,
} from './usePropertyInvalidation';
export type {
  AccessClientResolverResult,
  AccessContextValue,
  AccessErrorCategory,
  AccessFetchResult,
  AccessPermissions,
  AccessQueryClientLike,
  AccessQueryResponse,
  AccessSnapshot,
  AccessStatus,
  AuthorizedProperty,
  PropertyAccessRow,
  PropertyMemberAccessRow,
  PropertyRole,
  RefreshAccessOptions,
  RefreshAccessResult,
  SwitchPropertyResult,
} from './types';
