import { ALL_PROPERTIES_ID, type MockRoom, type MockTenant } from '@/types/home';

export type AddDueTenantSelection = {
  tenantId: string;
  roomId: string;
  propertyId: string;
};

let pendingSelection: AddDueTenantSelection | null = null;

export function setPendingAddDueTenantSelection(
  selection: AddDueTenantSelection
): void {
  pendingSelection = {
    tenantId: selection.tenantId.trim(),
    roomId: selection.roomId.trim(),
    propertyId: selection.propertyId.trim(),
  };
}

export function consumePendingAddDueTenantSelection(): AddDueTenantSelection | null {
  const current = pendingSelection;
  pendingSelection = null;
  if (!current || !current.tenantId || !current.propertyId) {
    return null;
  }
  return current;
}

export function clearPendingAddDueTenantSelection(): void {
  pendingSelection = null;
}

/**
 * Guards against accidentally selecting a tenant outside the active property scope.
 * When scope is ALL_PROPERTIES_ID, any valid propertyId is permitted.
 */
export function isTenantSelectionInPropertyScope(
  selection: Pick<AddDueTenantSelection, 'propertyId'>,
  propertyScope: string
): boolean {
  const normalizedScope = propertyScope.trim();
  if (!normalizedScope || normalizedScope === ALL_PROPERTIES_ID) {
    return Boolean(selection.propertyId.trim());
  }
  return selection.propertyId.trim() === normalizedScope;
}

/**
 * Resolves rooms strictly belonging to the active property scope, sorted naturally
 * by room number.
 */
export function getScopedRoomsForSelection(
  rooms: readonly MockRoom[],
  propertyScope: string
): MockRoom[] {
  const normalizedScope = propertyScope.trim();
  const filtered =
    !normalizedScope || normalizedScope === ALL_PROPERTIES_ID
      ? [...rooms]
      : rooms.filter((room) => room.propertyId === normalizedScope);

  return filtered.sort((a, b) =>
    a.roomNumber.localeCompare(b.roomNumber, undefined, { numeric: true })
  );
}

/**
 * Ensures every tenant shown in Stage 2 strictly belongs to the selected room's
 * property so two properties with the same room number can never cross-contaminate.
 */
export function filterTenantsForSelectedRoomProperty(
  roomTenants: readonly MockTenant[],
  selectedRoom: Pick<MockRoom, 'propertyId'>
): MockTenant[] {
  return roomTenants
    .filter((tenant) => tenant.propertyId === selectedRoom.propertyId)
    .sort((a, b) => a.name.localeCompare(b.name));
}
