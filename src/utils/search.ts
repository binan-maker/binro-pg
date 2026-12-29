import { formatPropertySubtitle } from '@/lib/property-form';
import { ALL_PROPERTIES_ID, type HomeDataset, type SearchResultItem } from '@/types/home';
import { filterByProperty } from '@/utils/finance';

export function searchHomeRecords(
  query: string,
  selectedPropertyId: string,
  dataset: HomeDataset
): SearchResultItem[] {
  const normalized = query.trim().toLowerCase();
  if (!normalized) {
    return [];
  }

  const propertyNames = new Map(dataset.properties.map((p) => [p.id, p.name]));
  const results: SearchResultItem[] = [];

  const scopedProperties =
    selectedPropertyId === ALL_PROPERTIES_ID
      ? dataset.properties
      : dataset.properties.filter((p) => p.id === selectedPropertyId);

  for (const tenant of filterByProperty(dataset.tenants, selectedPropertyId)) {
    const propertyName = propertyNames.get(tenant.propertyId) ?? 'Property';
    const haystack = `${tenant.name} room ${tenant.roomNumber} ${tenant.bedLabel} ${propertyName}`.toLowerCase();
    if (haystack.includes(normalized)) {
      results.push({
        id: tenant.id,
        kind: 'tenant',
        title: tenant.name,
        subtitle: `Room ${tenant.roomNumber} · ${tenant.bedLabel} · ${propertyName}`,
        propertyId: tenant.propertyId,
      });
    }
  }

  for (const room of filterByProperty(dataset.rooms, selectedPropertyId)) {
    const propertyName = propertyNames.get(room.propertyId) ?? 'Property';
    const haystack = `room ${room.roomNumber} ${room.floor} ${propertyName}`.toLowerCase();
    if (haystack.includes(normalized)) {
      results.push({
        id: room.id,
        kind: 'room',
        title: `Room ${room.roomNumber}`,
        subtitle: `${room.floor} · ${room.occupiedBeds}/${room.totalBeds} beds occupied · ${propertyName}`,
        propertyId: room.propertyId,
      });
    }
  }

  for (const property of scopedProperties) {
    const haystack = [
      property.name,
      property.type ?? '',
      property.ownerName ?? '',
      property.ownerPhone ?? '',
      property.country ?? '',
      property.state ?? '',
      property.city ?? '',
      property.area ?? '',
      property.pincode ?? '',
      property.fullAddress ?? '',
    ]
      .join(' ')
      .toLowerCase();
    if (haystack.includes(normalized)) {
      results.push({
        id: property.id,
        kind: 'property',
        title: property.name,
        subtitle: formatPropertySubtitle(property),
        propertyId: property.id,
      });
    }
  }

  return results;
}
