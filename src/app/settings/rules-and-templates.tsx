import { ScrollText } from 'lucide-react-native';

import { SettingsPlaceholderPage } from '@/components/settings/settings-placeholder-page';

export default function RulesAndTemplatesScreen() {
  return (
    <SettingsPlaceholderPage
      title="Rules and Templates"
      icon={ScrollText}
      description="Rules and Templates content and behaviour are awaiting their detailed specification in PLAN.md."
    />
  );
}
