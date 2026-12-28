import { HelpCircle } from 'lucide-react-native';

import { SettingsPlaceholderPage } from '@/components/settings/settings-placeholder-page';

export default function HelpScreen() {
  return (
    <SettingsPlaceholderPage
      title="Help"
      icon={HelpCircle}
      backLabel="Back to General Settings"
      description="Help content and interactions are awaiting their detailed specification in PLAN.md."
    />
  );
}
