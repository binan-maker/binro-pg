import { router } from 'expo-router';

import {
  FoundationBanner,
  ScreenContainer,
  ScreenHeader,
} from '@/components/layout';
import { ListRow, SectionHeader, StatusBadge, SurfaceCard } from '@/components/ui';
import { UiFoundationPreview } from '@/features/settings/UiFoundationPreview';
import { getPublicAppConfig } from '@/lib/config';
import { APP_ROUTES } from '@/types/navigation';

export default function SettingsScreen() {
  const config = getPublicAppConfig();

  return (
    <ScreenContainer
      header={
        <ScreenHeader
          title="Settings"
          subtitle="Application shell & foundation controls"
          showBack
        />
      }>
      <FoundationBanner />

      <SectionHeader
        title="Application Identity"
        subtitle="Current Stage 01 build configuration"
      />
      <SurfaceCard padded={false}>
        <ListRow
          title="Application"
          subtitle={config.stageLabel}
          leadingIcon="building"
          trailingText={config.appName}
          showDivider
        />
        <ListRow
          title="Version"
          subtitle="Primary launch target: Android"
          leadingIcon="info"
          trailingText={`v${config.version}`}
          showDivider
        />
        <ListRow
          title="Backend Integration"
          subtitle="Supabase planned for future stages"
          leadingIcon="lock"
          trailingAccessory={<StatusBadge label="Not Connected" tone="neutral" />}
        />
      </SurfaceCard>

      <SectionHeader
        title="Auth & Secondary Route Previews"
        subtitle="Verify navigation shell across secondary and auth routes"
      />
      <SurfaceCard padded={false}>
        <ListRow
          title="Sign In Preview (Phone OTP)"
          subtitle="Non-functional auth shell for owner & warden login"
          leadingIcon="lock"
          showChevron
          showDivider
          onPress={() => router.push(APP_ROUTES.SIGN_IN)}
        />
        <ListRow
          title="Staff Invitation Preview"
          subtitle="Non-functional warden invite acceptance screen"
          leadingIcon="staff"
          showChevron
          showDivider
          onPress={() => router.push(APP_ROUTES.INVITE)}
        />
        <ListRow
          title="Reports"
          subtitle="Navigate to Reports foundation screen"
          leadingIcon="reports"
          showChevron
          showDivider
          onPress={() => router.push(APP_ROUTES.REPORTS)}
        />
        <ListRow
          title="Staff & Wardens"
          subtitle="Navigate to Staff foundation screen"
          leadingIcon="tenants"
          showChevron
          onPress={() => router.push(APP_ROUTES.STAFF)}
        />
      </SurfaceCard>

      <UiFoundationPreview />
    </ScreenContainer>
  );
}
