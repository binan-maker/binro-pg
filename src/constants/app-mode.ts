/**
 * Central flag controlling whether isolated mock/demo datasets are active.
 *
 * Phase 7 keeps demo mode INACTIVE by default so authenticated users never see
 * fake properties, rooms, tenants, staff, or financial figures.
 * Existing mock data files and utilities are preserved intact for future use.
 */
export const DEMO_MODE_ENABLED = false;
