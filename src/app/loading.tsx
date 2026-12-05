import { ScreenContainer, ScreenHeader } from '@/components/layout';
import { LoadingState } from '@/components/ui';

export default function AccessLoadingScreen() {
  return (
    <ScreenContainer
      header={
        <ScreenHeader
          title="BinRo PG"
          subtitle="Checking access"
          showBrandMark
        />
      }>
      <LoadingState
        title="Verifying your access..."
        description="Restoring your session and checking your PG property permissions."
      />
    </ScreenContainer>
  );
}
