import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { router } from 'expo-router';

import { FoundationBanner, ScreenContainer, ScreenHeader } from '@/components/layout';
import { AppButton, AppInput, AppText, SurfaceCard } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { APP_ROUTES } from '@/types/navigation';

export default function SignInPlaceholderScreen() {
  const [phoneNumber, setPhoneNumber] = useState('');

  return (
    <ScreenContainer
      header={
        <ScreenHeader
          title="Sign In"
          subtitle="Phone OTP preview (not connected)"
          showBack
        />
      }>
      <FoundationBanner message="Authentication is not connected in Stage 01. Phone OTP sign-in via Supabase will be introduced in a later stage." />

      <SurfaceCard style={styles.card}>
        <View style={styles.headerText}>
          <AppText variant="heading" color="textPrimary">
            Owner & Warden Sign In
          </AppText>
          <AppText variant="body" color="textSecondary">
            BinRo PG is designed around mobile-number OTP sign-in so owners and wardens do not need email registration.
          </AppText>
        </View>

        <AppInput
          label="Mobile Number"
          required
          prefixText="+91"
          keyboardType="phone-pad"
          maxLength={10}
          value={phoneNumber}
          onChangeText={setPhoneNumber}
          placeholder="98765 43210"
          helperText="Stage 01 UI preview only. No OTP will be sent."
        />

        <AppButton
          label="Send OTP (Available in Future Stage)"
          disabled
          fullWidth
        />
      </SurfaceCard>

      <AppButton
        label="Return to App Shell"
        variant="outline"
        fullWidth
        onPress={() => router.replace(APP_ROUTES.HOME)}
      />
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: Spacing.lg,
  },
  headerText: {
    gap: Spacing.xs,
  },
});
