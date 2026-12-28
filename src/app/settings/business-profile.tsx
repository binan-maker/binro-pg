import { Briefcase } from 'lucide-react-native';

import { SettingsPlaceholderPage } from '@/components/settings/settings-placeholder-page';

export default function BusinessProfileScreen() {
  return (
    <SettingsPlaceholderPage
      title="Business Profile"
      icon={Briefcase}
      description="Business Profile fields and behaviour are awaiting their detailed specification in PLAN.md."
    />
  );
}
