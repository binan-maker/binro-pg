import {
  SecureSessionStorageError,
  SupabaseConfigurationError,
} from '@/lib/supabase/types';

import type { StructureErrorCategory } from './types';

export interface ClassifiedStructureError {
  category: StructureErrorCategory;
  message: string;
}

interface ErrorLike {
  name?: unknown;
  code?: unknown;
  status?: unknown;
  message?: unknown;
  details?: unknown;
}

function asErrorLike(error: unknown): ErrorLike {
  if (typeof error === 'object' && error !== null) {
    return error as ErrorLike;
  }
  return { message: typeof error === 'string' ? error : '' };
}

export type StructureOperationKind =
  | 'load'
  | 'occupancy'
  | 'create_building'
  | 'update_building'
  | 'create_floor'
  | 'update_floor'
  | 'create_room'
  | 'update_room'
  | 'create_bed'
  | 'update_bed';

/**
 * Maps PostgREST errors, PostgreSQL SQLSTATEs (23505, 23514, 23503, 42501),
 * Stage 02A/02A.1/03/03A triggers, and network/config failures to clear,
 * safe user-facing messages.
 */
export function classifyAndMapStructureError(
  error: unknown,
  operation: StructureOperationKind
): ClassifiedStructureError {
  if (error instanceof SupabaseConfigurationError) {
    return {
      category: 'config',
      message: 'Supabase is not configured in this environment yet.',
    };
  }

  if (error instanceof SecureSessionStorageError) {
    return {
      category: 'config',
      message:
        'Unable to read secure session storage on this device. Please sign in again.',
    };
  }

  const candidate = asErrorLike(error);
  const code =
    typeof candidate.code === 'string' ? candidate.code.toUpperCase() : '';
  const name =
    typeof candidate.name === 'string' ? candidate.name.toLowerCase() : '';
  const message =
    typeof candidate.message === 'string' ? candidate.message.toLowerCase() : '';
  const status = typeof candidate.status === 'number' ? candidate.status : null;

  if (
    message.includes('expo_public_supabase') ||
    message.includes('not configured')
  ) {
    return {
      category: 'config',
      message: 'Supabase is not configured in this environment yet.',
    };
  }

  if (
    name.includes('retryablefetcherror') ||
    name.includes('aborterror') ||
    message.includes('network request failed') ||
    message.includes('failed to fetch') ||
    message.includes('network error') ||
    message.includes('fetch failed') ||
    message.includes('timed out') ||
    message.includes('timeout') ||
    message.includes('econnrefused') ||
    message.includes('enotfound') ||
    status === 502 ||
    status === 503 ||
    status === 504
  ) {
    return {
      category: 'network',
      message:
        'Unable to reach BinRo PG right now. Check your internet connection and try again.',
    };
  }

  // Unique constraint violations (23505)
  if (code === '23505' || message.includes('duplicate key')) {
    if (
      message.includes('buildings_property_lower_name_uidx') ||
      operation.includes('building')
    ) {
      return {
        category: 'duplicate',
        message: 'A building with this name already exists in this property.',
      };
    }
    if (
      message.includes('floors_building_lower_label_uidx') ||
      operation.includes('floor')
    ) {
      return {
        category: 'duplicate',
        message: 'A floor with this label already exists in this building.',
      };
    }
    if (
      message.includes('rooms_floor_lower_label_uidx') ||
      operation.includes('room')
    ) {
      return {
        category: 'duplicate',
        message: 'A room with this label already exists on this floor.',
      };
    }
    if (
      message.includes('beds_room_lower_label_uidx') ||
      operation.includes('bed')
    ) {
      return {
        category: 'duplicate',
        message: 'A bed with this label already exists in this room.',
      };
    }
    return {
      category: 'duplicate',
      message: 'An item with this name or label already exists here.',
    };
  }

  // Stage 03 / Stage 03A active stay & deactivation guards
  if (message.includes('cannot deactivate a bed that has an active stay')) {
    return {
      category: 'occupancy_guard',
      message:
        'This bed has an active tenant stay and cannot be deactivated until the tenant vacates or transfers.',
    };
  }

  if (
    message.includes('cannot move a bed to another room while it has an active stay')
  ) {
    return {
      category: 'occupancy_guard',
      message:
        'This bed has an active tenant stay and cannot be moved to another room.',
    };
  }

  if (
    message.includes('cannot move a room to another floor while it contains a bed with an active stay')
  ) {
    return {
      category: 'occupancy_guard',
      message:
        'This room contains an active tenant stay and cannot be moved to another floor.',
    };
  }

  if (
    message.includes('cannot move a floor to another building while it contains a bed with an active stay')
  ) {
    return {
      category: 'occupancy_guard',
      message:
        'This floor contains an active tenant stay and cannot be moved to another building.',
    };
  }

  // Stage 02A.1 inactive parent reassignment triggers
  if (message.includes('cannot reassign floor to an inactive building')) {
    return {
      category: 'inactive_parent',
      message: 'Cannot move a floor into an inactive building. Reactivate it first.',
    };
  }
  if (message.includes('cannot reassign room to an inactive floor')) {
    return {
      category: 'inactive_parent',
      message: 'Cannot move a room into an inactive floor. Reactivate it first.',
    };
  }
  if (message.includes('cannot reassign bed to an inactive room')) {
    return {
      category: 'inactive_parent',
      message: 'Cannot move a bed into an inactive room. Reactivate it first.',
    };
  }

  // Foreign key / cross-property mismatch
  if (
    code === '23503' ||
    message.includes('belongs to a different property') ||
    message.includes('foreign key')
  ) {
    return {
      category: 'relationship',
      message: 'Selected parent does not belong to the active property.',
    };
  }

  // Auth vs RLS permission denials
  if (
    status === 401 ||
    message.includes('jwt expired') ||
    message.includes('invalid jwt') ||
    message.includes('authentication required')
  ) {
    return {
      category: 'auth',
      message: 'Your sign-in session has expired. Please sign in again.',
    };
  }

  if (
    code === '42501' ||
    code === 'PGRST301' ||
    status === 403 ||
    message.includes('row-level security') ||
    message.includes('permission denied') ||
    message.includes('not accessible')
  ) {
    if (operation === 'load' || operation === 'occupancy') {
      return {
        category: 'permission',
        message: 'You do not have access to view this property structure.',
      };
    }
    return {
      category: 'permission',
      message:
        'Only the owner of an active property can add or edit buildings, floors, rooms, and beds under an active parent.',
    };
  }

  if (code === '23514' || status === 400 || status === 422) {
    return {
      category: 'validation',
      message: 'The submitted structure details violated a validation rule. Check your inputs and try again.',
    };
  }

  const fallbackByOperation: Record<StructureOperationKind, string> = {
    load: 'Unable to load property structure right now. Please try again.',
    occupancy: 'Occupancy data is currently unavailable. Tap Retry to refresh.',
    create_building: 'Unable to create building right now. Please try again.',
    update_building: 'Unable to update building right now. Please try again.',
    create_floor: 'Unable to create floor right now. Please try again.',
    update_floor: 'Unable to update floor right now. Please try again.',
    create_room: 'Unable to create room right now. Please try again.',
    update_room: 'Unable to update room right now. Please try again.',
    create_bed: 'Unable to add bed right now. Please try again.',
    update_bed: 'Unable to update bed right now. Please try again.',
  };

  return {
    category: 'unknown',
    message: fallbackByOperation[operation],
  };
}
