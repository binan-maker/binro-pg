import { router } from 'expo-router';

import { FoundationBanner, ScreenContainer, ScreenHeader } from '@/components/layout';
import { AppButton, EmptyState } from '@/components/ui';
import { APP_ROUTES } from '@/types/navigation';

export default function InvitePlaceholderScreen() {
  return (
    <ScreenContainer
      header={
        <ScreenHeader
          title="Staff Invitation"
          subtitle="Warden onboarding preview"
          showBack
        />
      }>
      <FoundationBanner message="Staff invitation links and property-scoped permissions are planned for a future stage and are not active in Stage 01." />

      <EmptyState
        icon="staff"
        title="Warden Invitation Flow"
        description="When an owner invites a warden to manage a PG property, this screen will verify the invitation and grant property-specific access."
        actionLabel="Return to App Shell"
        onActionPress={() => router.replace(APP_ROUTES.HOME)}
      />

      <AppButton
        label="Open Sign In Preview"
        variant="ghost"
        fullWidth
        onPress={() => router.push(APP_ROUTES.SIGN_IN)}
      />
    </ScreenContainer>
  );
}
