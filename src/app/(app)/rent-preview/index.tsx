import { ScreenContainer, ScreenHeader } from '@/components/layout';
import { StatusBadge } from '@/components/ui';
import { RentCalculatorPreview } from '@/features/rent/RentCalculatorPreview';

export default function RentPreviewScreen() {
  return (
    <ScreenContainer
      header={
        <ScreenHeader
          title="Rent Agreements & Math"
          subtitle="Stage 04 deterministic rent calculation"
          showBack
          rightAction={<StatusBadge label="Stage 04 Preview" tone="info" />}
        />
      }>
      <RentCalculatorPreview />
    </ScreenContainer>
  );
}
