import { BedDouble, BedSingle, Building2 } from 'lucide-react-native';

import { SectionTabs, type SectionTabOption } from '@/components/ui/section-tabs';
import type { RoomTab } from '@/types/property';

const ROOM_TAB_OPTIONS: readonly SectionTabOption<RoomTab>[] = [
  { id: 'all', label: 'All Rooms', icon: Building2 },
  { id: 'vacant', label: 'Vacant', icon: BedSingle },
  { id: 'occupied', label: 'Occupied', icon: BedDouble },
];

type RoomTabsProps = {
  activeTab: RoomTab;
  onChangeTab: (tab: RoomTab) => void;
};

export function RoomTabs({ activeTab, onChangeTab }: RoomTabsProps) {
  return (
    <SectionTabs
      options={ROOM_TAB_OPTIONS}
      activeId={activeTab}
      onChange={onChangeTab}
      accessibilityLabelSuffix="tab"
      scrollable
    />
  );
}
