import { Banknote, CalendarClock, Receipt, RotateCcw } from 'lucide-react-native';

import { SectionTabs, type SectionTabOption } from '@/components/ui/section-tabs';
import type { FinanceTab } from '@/types/home';

const FINANCE_TAB_OPTIONS: readonly SectionTabOption<FinanceTab>[] = [
  { id: 'due', label: 'Dues', icon: CalendarClock },
  { id: 'collection', label: 'Collection', icon: Banknote },
  { id: 'expenses', label: 'Expenses', icon: Receipt },
  { id: 'refunds', label: 'Refunds', icon: RotateCcw },
];

type FinanceTabsProps = {
  activeTab: FinanceTab;
  onChangeTab: (tab: FinanceTab) => void;
};

export function FinanceTabs({ activeTab, onChangeTab }: FinanceTabsProps) {
  return (
    <SectionTabs
      options={FINANCE_TAB_OPTIONS}
      activeId={activeTab}
      onChange={onChangeTab}
      accessibilityLabelSuffix="tab"
    />
  );
}
