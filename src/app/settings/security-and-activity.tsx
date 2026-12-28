import { ShieldCheck } from 'lucide-react-native';

import { SettingsPlaceholderPage } from '@/components/settings/settings-placeholder-page';

export default function SecurityAndActivityScreen() {
  return (
    <SettingsPlaceholderPage
      title="Security and Activity"
      icon={ShieldCheck}
      description="Security settings and account activity details are awaiting their detailed specification in PLAN.md."
    />
  );
}
