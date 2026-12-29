import { CalendarCheck, Users } from 'lucide-react-native';

import { SectionTabs, type SectionTabOption } from '@/components/ui/section-tabs';
import type { TenantsSectionTab } from '@/types/tenants';

const TENANTS_TAB_OPTIONS: readonly SectionTabOption<TenantsSectionTab>[] = [
  { id: 'tenants', label: 'Tenants', icon: Users },
  { id: 'next_booking', label: 'Next Booking', icon: CalendarCheck },
];

type TenantsSectionTabsProps = {
  activeSection: TenantsSectionTab;
  onChangeSection: (section: TenantsSectionTab) => void;
};

export function TenantsSectionTabs({
  activeSection,
  onChangeSection,
}: TenantsSectionTabsProps) {
  return (
    <SectionTabs
      options={TENANTS_TAB_OPTIONS}
      activeId={activeSection}
      onChange={onChangeSection}
      accessibilityLabelSuffix="section"
    />
  );
}
