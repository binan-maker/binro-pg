import { FileText } from 'lucide-react-native';

import { SettingsPlaceholderPage } from '@/components/settings/settings-placeholder-page';

export default function TermsAndConditionsScreen() {
  return (
    <SettingsPlaceholderPage
      title="Terms and Conditions"
      icon={FileText}
      backLabel="Back to General Settings"
      description="Terms and Conditions content is awaiting its detailed specification in PLAN.md."
    />
  );
}
