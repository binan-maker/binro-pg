import type { Href } from 'expo-router';

import type { OnboardingResolutionStatus } from '@/features/onboarding';
import type { IncomingTransferLoadStatus } from '@/features/ownership/types';
import { APP_ROUTES } from '@/types/navigation';

import type { AccessStatus, PropertyRole } from './types';

export interface RoutingSnapshotInput {
  isAuthLoading: boolean;
  isAuthenticated: boolean;
  accessStatus: AccessStatus;
  activeRole: PropertyRole | null;
  onboardingStatus: OnboardingResolutionStatus;
  hasOnboardingCompletion?: boolean;
  hasOwnerRegistration?: boolean;
  hasPendingOwnerClaim?: boolean;
  isAccountBlocked?: boolean;
  isPostOtpResolving?: boolean;
  hasPendingToken: boolean;
  inactiveMembershipCount: number;
  archivedPropertyCount: number;
  incomingTransferStatus?: IncomingTransferLoadStatus;
  hasPendingIncomingTransfer?: boolean;
}

export interface RouteAccessGuards {
  isResolving: boolean;
  canAccessApp: boolean;
  appRedirectTo: Href;
  canAccessLoading: boolean;
  loadingRedirectTo: Href;
  canAccessSignIn: boolean;
  signInRedirectTo: Href;
  canAccessSignUp: boolean;
  signUpRedirectTo: Href;
  canAccessOnboarding: boolean;
  onboardingRedirectTo: Href;
  canAccessNoAccess: boolean;
  noAccessRedirectTo: Href;
  canAccessIncomingTransfer: boolean;
  incomingTransferRedirectTo: Href;
  canAccessInvite: boolean;
  canAccessOwnerRoutes: boolean;
  ownerRedirectTo: Href;
  canAccessWardenRoutes: boolean;
  wardenRedirectTo: Href;
  defaultAuthenticatedDestination: Href;
}

/**
 * Single authoritative route-guard and destination evaluator for Root, (auth),
 * (app), and (tabs) Expo Router layouts.
 *
 * Security & navigation invariants:
 * - Every `redirectTo` destination ALWAYS has `guard === true` in that exact state.
 * - Protected `(app)` screens never have `canAccessApp === true` while loading,
 *   unauthenticated, blocked, errored, or unassigned.
 * - OTP authentication alone does NOT authorize `(auth)/onboarding`: `canAccessOnboarding`
 *   requires `hasOwnerRegistration === true` (or active completion transition).
 *   Unregistered OTP-authenticated users are restricted to `(auth)/sign-up` (Case B)
 *   until Owner Registration is verified.
 * - While `isPostOtpResolving` is active on `/verify-otp`, sign-in/sign-up/verify-otp
 *   remain reachable so post-OTP RPC checks (`register_verified_owner` /
 *   `get_authenticated_account_state`) complete before any route transition.
 */
export function resolveRouteAccessGuards(
  input: RoutingSnapshotInput
): RouteAccessGuards {
  const {
    isAuthLoading,
    isAuthenticated,
    accessStatus,
    activeRole,
    onboardingStatus,
    hasOnboardingCompletion = false,
    hasOwnerRegistration = false,
    hasPendingOwnerClaim = false,
    isAccountBlocked = false,
    isPostOtpResolving = false,
    hasPendingToken,
    inactiveMembershipCount,
    archivedPropertyCount,
    incomingTransferStatus = 'ready',
    hasPendingIncomingTransfer = false,
  } = input;

  if (!isAuthLoading && isAuthenticated && isPostOtpResolving) {
    const onboardingAllowed = Boolean(hasOwnerRegistration) && !isAccountBlocked;
    return {
      isResolving: false,
      canAccessApp: false,
      appRedirectTo: APP_ROUTES.VERIFY_OTP,
      canAccessLoading: false,
      loadingRedirectTo: APP_ROUTES.VERIFY_OTP,
      canAccessSignIn: true,
      signInRedirectTo: APP_ROUTES.SIGN_IN,
      canAccessSignUp: true,
      signUpRedirectTo: APP_ROUTES.SIGN_UP,
      canAccessOnboarding: onboardingAllowed,
      onboardingRedirectTo: onboardingAllowed
        ? APP_ROUTES.OWNER_ONBOARDING
        : APP_ROUTES.SIGN_UP,
      canAccessNoAccess: true,
      noAccessRedirectTo: APP_ROUTES.NO_ACCESS,
      canAccessIncomingTransfer: true,
      incomingTransferRedirectTo: APP_ROUTES.INCOMING_OWNERSHIP_TRANSFER,
      canAccessInvite: true,
      canAccessOwnerRoutes: false,
      ownerRedirectTo: APP_ROUTES.VERIFY_OTP,
      canAccessWardenRoutes: false,
      wardenRedirectTo: APP_ROUTES.VERIFY_OTP,
      defaultAuthenticatedDestination: APP_ROUTES.VERIFY_OTP,
    };
  }

  const isOnboardingLoadingForUnassigned =
    isAuthenticated &&
    accessStatus === 'no_access' &&
    (onboardingStatus === 'loading' || onboardingStatus === 'unauthenticated');

  const isIncomingTransferLoadingForUnassigned =
    isAuthenticated &&
    accessStatus === 'no_access' &&
    !hasPendingToken &&
    (incomingTransferStatus === 'loading' ||
      incomingTransferStatus === 'unauthenticated');

  const isResolving =
    isAuthLoading ||
    (isAuthenticated &&
      (accessStatus === 'loading' ||
        accessStatus === 'unauthenticated' ||
        isOnboardingLoadingForUnassigned ||
        isIncomingTransferLoadingForUnassigned));

  const hasVerifiedAppAccess =
    !isResolving &&
    isAuthenticated &&
    !isAccountBlocked &&
    (accessStatus === 'owner' || accessStatus === 'warden') &&
    activeRole !== null &&
    accessStatus === activeRole;

  if (isResolving) {
    const resolvingTarget = hasPendingToken
      ? APP_ROUTES.INVITE
      : APP_ROUTES.LOADING;
    return {
      isResolving: true,
      canAccessApp: false,
      appRedirectTo: APP_ROUTES.LOADING,
      canAccessLoading: true,
      loadingRedirectTo: APP_ROUTES.LOADING,
      canAccessSignIn: false,
      signInRedirectTo: resolvingTarget,
      canAccessSignUp: false,
      signUpRedirectTo: resolvingTarget,
      canAccessOnboarding: false,
      onboardingRedirectTo: APP_ROUTES.LOADING,
      canAccessNoAccess: false,
      noAccessRedirectTo: APP_ROUTES.LOADING,
      canAccessIncomingTransfer: false,
      incomingTransferRedirectTo: APP_ROUTES.LOADING,
      canAccessInvite: true,
      canAccessOwnerRoutes: false,
      ownerRedirectTo: APP_ROUTES.LOADING,
      canAccessWardenRoutes: false,
      wardenRedirectTo: APP_ROUTES.LOADING,
      defaultAuthenticatedDestination: APP_ROUTES.LOADING,
    };
  }

  if (!isAuthenticated) {
    return {
      isResolving: false,
      canAccessApp: false,
      appRedirectTo: APP_ROUTES.SIGN_IN,
      canAccessLoading: false,
      loadingRedirectTo: hasPendingToken ? APP_ROUTES.INVITE : APP_ROUTES.SIGN_IN,
      canAccessSignIn: true,
      signInRedirectTo: APP_ROUTES.SIGN_IN,
      canAccessSignUp: true,
      signUpRedirectTo: APP_ROUTES.SIGN_UP,
      canAccessOnboarding: false,
      onboardingRedirectTo: APP_ROUTES.SIGN_IN,
      canAccessNoAccess: false,
      noAccessRedirectTo: APP_ROUTES.SIGN_IN,
      canAccessIncomingTransfer: false,
      incomingTransferRedirectTo: APP_ROUTES.SIGN_IN,
      canAccessInvite: true,
      canAccessOwnerRoutes: false,
      ownerRedirectTo: APP_ROUTES.SIGN_IN,
      canAccessWardenRoutes: false,
      wardenRedirectTo: APP_ROUTES.SIGN_IN,
      defaultAuthenticatedDestination: APP_ROUTES.SIGN_IN,
    };
  }

  if (hasVerifiedAppAccess) {
    const isOwner = activeRole === 'owner';
    const postAuthTarget = hasPendingToken ? APP_ROUTES.INVITE : APP_ROUTES.HOME;

    return {
      isResolving: false,
      canAccessApp: true,
      appRedirectTo: APP_ROUTES.HOME,
      canAccessLoading: false,
      loadingRedirectTo: postAuthTarget,
      canAccessSignIn: false,
      signInRedirectTo: postAuthTarget,
      canAccessSignUp: false,
      signUpRedirectTo: postAuthTarget,
      canAccessOnboarding: false,
      onboardingRedirectTo: APP_ROUTES.HOME,
      canAccessNoAccess: false,
      noAccessRedirectTo: APP_ROUTES.HOME,
      canAccessIncomingTransfer: true,
      incomingTransferRedirectTo: APP_ROUTES.INCOMING_OWNERSHIP_TRANSFER,
      canAccessInvite: true,
      canAccessOwnerRoutes: isOwner,
      ownerRedirectTo: APP_ROUTES.HOME,
      canAccessWardenRoutes: true,
      wardenRedirectTo: APP_ROUTES.HOME,
      defaultAuthenticatedDestination: APP_ROUTES.HOME,
    };
  }

  // Authenticated without active property access (`no_access`, `error`, or blocked).
  const hasRegisteredOwner =
    Boolean(hasOwnerRegistration) ||
    (onboardingStatus === 'completed' && Boolean(hasOnboardingCompletion));

  const isPostOnboardingTransition =
    !isAccountBlocked &&
    onboardingStatus === 'completed' &&
    Boolean(hasOnboardingCompletion);

  const hasActionableIncomingTransfer =
    !isAccountBlocked &&
    accessStatus === 'no_access' &&
    Boolean(hasPendingIncomingTransfer);

  const isOwnerOnboardingRequired =
    !isAccountBlocked &&
    accessStatus === 'no_access' &&
    onboardingStatus === 'incomplete' &&
    hasRegisteredOwner &&
    inactiveMembershipCount === 0 &&
    archivedPropertyCount === 0 &&
    !hasPendingOwnerClaim;

  const isOwnerRegistrationRequired =
    !isAccountBlocked &&
    accessStatus === 'no_access' &&
    onboardingStatus === 'incomplete' &&
    !hasRegisteredOwner &&
    inactiveMembershipCount === 0 &&
    archivedPropertyCount === 0 &&
    !hasPendingOwnerClaim;

  const fallbackUnassignedRoute = isAccountBlocked
    ? APP_ROUTES.NO_ACCESS
    : isPostOnboardingTransition
      ? APP_ROUTES.OWNER_ONBOARDING
      : hasActionableIncomingTransfer
        ? APP_ROUTES.INCOMING_OWNERSHIP_TRANSFER
        : hasPendingOwnerClaim
          ? APP_ROUTES.NO_ACCESS
          : isOwnerOnboardingRequired
            ? APP_ROUTES.OWNER_ONBOARDING
            : isOwnerRegistrationRequired
              ? APP_ROUTES.SIGN_UP
              : APP_ROUTES.NO_ACCESS;

  const targetDestination = hasPendingToken
    ? APP_ROUTES.INVITE
    : fallbackUnassignedRoute;

  const canAccessOnboarding =
    !isAccountBlocked &&
    accessStatus === 'no_access' &&
    ((hasRegisteredOwner && onboardingStatus !== 'completed') ||
      isPostOnboardingTransition);

  const canAccessSignUp = !isAccountBlocked && isOwnerRegistrationRequired;

  return {
    isResolving: false,
    canAccessApp: false,
    appRedirectTo: fallbackUnassignedRoute,
    canAccessLoading: false,
    loadingRedirectTo: targetDestination,
    canAccessSignIn: false,
    signInRedirectTo: targetDestination,
    canAccessSignUp,
    signUpRedirectTo: targetDestination,
    canAccessOnboarding,
    onboardingRedirectTo: fallbackUnassignedRoute,
    canAccessNoAccess: true,
    noAccessRedirectTo: APP_ROUTES.NO_ACCESS,
    canAccessIncomingTransfer: !isAccountBlocked,
    incomingTransferRedirectTo: isAccountBlocked
      ? APP_ROUTES.NO_ACCESS
      : APP_ROUTES.INCOMING_OWNERSHIP_TRANSFER,
    canAccessInvite: true,
    canAccessOwnerRoutes: false,
    ownerRedirectTo: fallbackUnassignedRoute,
    canAccessWardenRoutes: false,
    wardenRedirectTo: fallbackUnassignedRoute,
    defaultAuthenticatedDestination: targetDestination,
  };
}

export type AppRouteIdentifier =
  | '/'
  | '/rooms'
  | '/tenants'
  | '/payments'
  | '/payments/record'
  | '/payments/[paymentId]'
  | '/payments/replace/[paymentId]'
  | '/deposits'
  | '/deposits/create'
  | '/deposits/[depositId]'
  | '/reports'
  | '/reports/monthly-collection'
  | '/reports/pending-rent'
  | '/reports/occupancy'
  | '/reports/active-tenants'
  | '/reports/security-deposits'
  | '/reports/audit'
  | '/staff'
  | '/settings'
  | '/settings/profile'
  | '/settings/edit-property'
  | '/settings/add-property'
  | '/settings/archived-properties'
  | '/settings/ownership-transfer'
  | '/rent-preview'
  | '/sign-in'
  | '/sign-up'
  | '/verify-otp'
  | '/onboarding'
  | '/no-access'
  | '/ownership-transfer'
  | '/invite'
  | '/invite/[token]'
  | '/loading'
  | '/structure/building/[buildingId]'
  | '/structure/floor/[floorId]'
  | '/structure/room/[roomId]'
  | '/tenants/[tenantId]'
  | '/stays/allocate'
  | '/stays/transfer';

/**
 * Evaluates whether a route path is permitted under the resolved guards and,
 * if blocked, returns the exact redirect destination (matching `Stack.Protected` / `Tabs.Protected`).
 */
export function evaluateRouteNavigation(
  route: AppRouteIdentifier,
  input: RoutingSnapshotInput
): { allowed: boolean; redirectTo: Href | null } {
  const guards = resolveRouteAccessGuards(input);

  switch (route) {
    case '/loading':
      return {
        allowed: guards.canAccessLoading,
        redirectTo: guards.canAccessLoading ? null : guards.loadingRedirectTo,
      };
    case '/sign-in':
    case '/verify-otp':
      return {
        allowed: guards.canAccessSignIn,
        redirectTo: guards.canAccessSignIn ? null : guards.signInRedirectTo,
      };
    case '/sign-up':
      return {
        allowed: guards.canAccessSignUp,
        redirectTo: guards.canAccessSignUp ? null : guards.signUpRedirectTo,
      };
    case '/onboarding':
      return {
        allowed: guards.canAccessOnboarding,
        redirectTo: guards.canAccessOnboarding ? null : guards.onboardingRedirectTo,
      };
    case '/no-access':
      return {
        allowed: guards.canAccessNoAccess,
        redirectTo: guards.canAccessNoAccess ? null : guards.noAccessRedirectTo,
      };
    case '/ownership-transfer':
      return {
        allowed: guards.canAccessIncomingTransfer,
        redirectTo: guards.canAccessIncomingTransfer
          ? null
          : guards.incomingTransferRedirectTo,
      };
    case '/invite':
    case '/invite/[token]':
      return {
        allowed: guards.canAccessInvite,
        redirectTo: null,
      };
    case '/staff':
    case '/settings/profile':
    case '/settings/edit-property':
    case '/settings/add-property':
    case '/settings/archived-properties':
    case '/settings/ownership-transfer':
    case '/payments/record':
    case '/payments/replace/[paymentId]':
    case '/deposits/create':
    case '/reports/audit':
      if (!guards.canAccessApp) {
        return { allowed: false, redirectTo: guards.appRedirectTo };
      }
      if (!guards.canAccessOwnerRoutes) {
        return { allowed: false, redirectTo: guards.ownerRedirectTo };
      }
      return { allowed: true, redirectTo: null };
    case '/':
    case '/rooms':
    case '/structure/building/[buildingId]':
    case '/structure/floor/[floorId]':
    case '/structure/room/[roomId]':
    case '/tenants':
    case '/tenants/[tenantId]':
    case '/stays/allocate':
    case '/stays/transfer':
    case '/payments':
    case '/payments/[paymentId]':
    case '/deposits':
    case '/deposits/[depositId]':
    case '/reports':
    case '/reports/monthly-collection':
    case '/reports/pending-rent':
    case '/reports/occupancy':
    case '/reports/active-tenants':
    case '/reports/security-deposits':
      if (!guards.canAccessApp) {
        return { allowed: false, redirectTo: guards.appRedirectTo };
      }
      if (!guards.canAccessWardenRoutes) {
        return { allowed: false, redirectTo: guards.wardenRedirectTo };
      }
      return { allowed: true, redirectTo: null };
    case '/settings':
    case '/rent-preview':
      return {
        allowed: guards.canAccessApp,
        redirectTo: guards.canAccessApp ? null : guards.appRedirectTo,
      };
  }
}
