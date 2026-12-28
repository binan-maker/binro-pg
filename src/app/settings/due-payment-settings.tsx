import { Wallet } from 'lucide-react-native';

import { SettingsPlaceholderPage } from '@/components/settings/settings-placeholder-page';

export default function DuePaymentSettingsScreen() {
  return (
    <SettingsPlaceholderPage
      title="Due Payment Settings"
      icon={Wallet}
      description="Due Payment Settings options and behaviour are awaiting their detailed specification in PLAN.md."
    />
  );
}
