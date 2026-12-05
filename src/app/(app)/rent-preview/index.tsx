import { ScreenContainer, ScreenHeader } from '@/components/layout';
import { StatusBadge } from '@/components/ui';
import { useAccess } from '@/features/access';
import { RentCalculatorPreview } from '@/features/rent/RentCalculatorPreview';

export default function RentPreviewScreen() {
  const { activeProperty } = useAccess();

  return (
    <ScreenContainer
      header={
        <ScreenHeader
          title="Rent Agreements & Math"
          subtitle={
            activeProperty
              ? `${activeProperty.name} · Rent calculation preview`
              : 'Stage 04 deterministic rent calculation'
          }
          showBack
          rightAction={
            <StatusBadge
              label={
                activeProperty?.role === 'warden'
                  ? 'Warden · Read-Only'
                  : 'Stage 04 Preview'
              }
              tone="info"
            />
          }
        />
      }>
      <RentCalculatorPreview actualRole={activeProperty?.role ?? null} />
    </ScreenContainer>
  );
}
