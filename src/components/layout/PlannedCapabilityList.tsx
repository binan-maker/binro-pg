import { ListRow, SectionHeader, StatusBadge, SurfaceCard } from '@/components/ui';
import { PlannedCapabilityItem } from '@/types/common';

export interface PlannedCapabilityListProps {
  title: string;
  subtitle?: string;
  items: PlannedCapabilityItem[];
}

export function PlannedCapabilityList({
  title,
  subtitle,
  items,
}: PlannedCapabilityListProps) {
  return (
    <>
      <SectionHeader title={title} subtitle={subtitle} />
      <SurfaceCard padded={false}>
        {items.map((item, index) => (
          <ListRow
            key={item.id}
            title={item.title}
            subtitle={item.description}
            showDivider={index < items.length - 1}
            trailingAccessory={
              item.ownerOnly ? <StatusBadge label="Owner" tone="neutral" /> : undefined
            }
          />
        ))}
      </SurfaceCard>
    </>
  );
}
