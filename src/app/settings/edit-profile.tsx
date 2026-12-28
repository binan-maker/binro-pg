import { UserRoundPen } from 'lucide-react-native';

import { SettingsPlaceholderPage } from '@/components/settings/settings-placeholder-page';

export default function EditProfileScreen() {
  return (
    <SettingsPlaceholderPage
      title="Edit Profile"
      icon={UserRoundPen}
      description="Edit Profile fields and behaviour are awaiting their detailed specification in PLAN.md."
    />
  );
}
