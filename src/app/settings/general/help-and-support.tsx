import { LifeBuoy } from 'lucide-react-native';

import { SettingsPlaceholderPage } from '@/components/settings/settings-placeholder-page';

export default function HelpAndSupportScreen() {
  return (
    <SettingsPlaceholderPage
      title="Help and Support"
      icon={LifeBuoy}
      backLabel="Back to General Settings"
      description="Help and Support content and interactions are awaiting their detailed specification in PLAN.md."
    />
  );
}
