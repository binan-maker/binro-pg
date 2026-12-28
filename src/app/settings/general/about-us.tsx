import { Info } from 'lucide-react-native';

import { SettingsPlaceholderPage } from '@/components/settings/settings-placeholder-page';

export default function AboutUsScreen() {
  return (
    <SettingsPlaceholderPage
      title="About Us"
      icon={Info}
      backLabel="Back to General Settings"
      description="About Us content is awaiting its detailed specification in PLAN.md."
    />
  );
}
