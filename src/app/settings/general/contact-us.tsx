import { Mail } from 'lucide-react-native';

import { SettingsPlaceholderPage } from '@/components/settings/settings-placeholder-page';

export default function ContactUsScreen() {
  return (
    <SettingsPlaceholderPage
      title="Contact Us"
      icon={Mail}
      backLabel="Back to General Settings"
      description="Contact Us details and interactions are awaiting their detailed specification in PLAN.md."
    />
  );
}
