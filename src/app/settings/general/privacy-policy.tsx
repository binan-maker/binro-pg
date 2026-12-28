import { Shield } from 'lucide-react-native';

import { SettingsPlaceholderPage } from '@/components/settings/settings-placeholder-page';

export default function PrivacyPolicyScreen() {
  return (
    <SettingsPlaceholderPage
      title="Privacy Policy"
      icon={Shield}
      backLabel="Back to General Settings"
      description="Privacy Policy content is awaiting its detailed specification in PLAN.md."
    />
  );
}
