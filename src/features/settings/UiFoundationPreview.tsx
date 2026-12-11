import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import {
  AppButton,
  AppInput,
  AppText,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  LoadingState,
  SectionHeader,
  StatusBadge,
  SurfaceCard,
} from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { AsyncUiState } from '@/types/common';

export function UiFoundationPreview() {
  const [previewState, setPreviewState] = useState<AsyncUiState>('ready');
  const [samplePhone, setSamplePhone] = useState('');
  const [dialogVisible, setDialogVisible] = useState(false);

  return (
    <View style={styles.container}>
      <SectionHeader
        title="UI Foundation Preview"
        subtitle="Verify reusable states, inputs, buttons, and confirmation dialog"
      />

      <SurfaceCard style={styles.card}>
        <View style={styles.rowBetween}>
          <AppText variant="subheading" color="textPrimary">
            State Foundation Switcher
          </AppText>
          <StatusBadge label={previewState.toUpperCase()} tone="info" />
        </View>

        <View style={styles.buttonGrid}>
          <AppButton
            label="Ready"
            size="sm"
            variant={previewState === 'ready' ? 'primary' : 'outline'}
            onPress={() => setPreviewState('ready')}
            style={styles.gridItem}
          />
          <AppButton
            label="Loading"
            size="sm"
            variant={previewState === 'loading' ? 'primary' : 'outline'}
            onPress={() => setPreviewState('loading')}
            style={styles.gridItem}
          />
          <AppButton
            label="Empty"
            size="sm"
            variant={previewState === 'empty' ? 'primary' : 'outline'}
            onPress={() => setPreviewState('empty')}
            style={styles.gridItem}
          />
          <AppButton
            label="Error"
            size="sm"
            variant={previewState === 'error' ? 'primary' : 'outline'}
            onPress={() => setPreviewState('error')}
            style={styles.gridItem}
          />
        </View>
      </SurfaceCard>

      {previewState === 'loading' ? (
        <LoadingState
          title="Loading Preview State"
          description="Demonstrates the reusable loading indicator used across data screens."
        />
      ) : null}

      {previewState === 'empty' ? (
        <EmptyState
          icon="rooms"
          title="Empty State Foundation"
          description="Demonstrates how screens guide owners and wardens when no records exist yet."
          actionLabel="Reset to Ready"
          onActionPress={() => setPreviewState('ready')}
        />
      ) : null}

      {previewState === 'error' ? (
        <ErrorState
          title="Error State Foundation"
          message="Demonstrates plain-language error recovery with a 48dp retry button."
          retryLabel="Recover Preview"
          onRetry={() => setPreviewState('ready')}
        />
      ) : null}

      {previewState === 'ready' ? (
        <SurfaceCard style={styles.card}>
          <AppInput
            label="Sample Input Field"
            prefixText="+91"
            keyboardType="phone-pad"
            maxLength={10}
            value={samplePhone}
            onChangeText={setSamplePhone}
            placeholder="98765 43210"
            helperText="Reusable input field preview (no data is saved or submitted)."
          />

          <View style={styles.dialogTriggerRow}>
            <AppButton
              label="Preview Confirmation Dialog"
              variant="secondary"
              fullWidth
              onPress={() => setDialogVisible(true)}
            />
          </View>
        </SurfaceCard>
      ) : null}

      <ConfirmDialog
        visible={dialogVisible}
        icon="shield"
        title="Confirm Action Foundation"
        message="This reusable confirmation dialog guards critical actions such as tenant check-out or payment reversal requests across property workflows."
        confirmLabel="Understood"
        cancelLabel="Close"
        onConfirm={() => setDialogVisible(false)}
        onCancel={() => setDialogVisible(false)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: Spacing.md,
  },
  card: {
    gap: Spacing.md,
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  buttonGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.sm,
  },
  gridItem: {
    flexGrow: 1,
    minWidth: 100,
  },
  dialogTriggerRow: {
    paddingTop: Spacing.xs,
  },
});
