import { FileSignature } from 'lucide-react-native';

import { SettingsPlaceholderPage } from '@/components/settings/settings-placeholder-page';

export default function AgreementManagementScreen() {
  return (
    <SettingsPlaceholderPage
      title="Agreement Management"
      icon={FileSignature}
      description="Agreement Management features and behaviour are awaiting their detailed specification in PLAN.md."
    />
  );
}
