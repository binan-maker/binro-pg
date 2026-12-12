import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { AppButton, AppIcon, AppText } from '@/components/ui';
import { LayoutConstants, Radii, Spacing } from '@/constants/theme';
import {
  LEGAL_DOCUMENT_CONTENT,
  type LegalDocumentType,
} from '@/features/auth';
import { useResponsiveLayout } from '@/hooks/use-responsive-layout';
import { useTheme } from '@/hooks/use-theme';

export interface LegalConsentModalProps {
  documentType: LegalDocumentType | null;
  onClose: () => void;
}

export function LegalConsentModal({
  documentType,
  onClose,
}: LegalConsentModalProps) {
  const { colors } = useTheme();
  const layout = useResponsiveLayout();
  const content = documentType ? LEGAL_DOCUMENT_CONTENT[documentType] : null;

  return (
    <Modal
      visible={content !== null}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={onClose}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Dismiss legal document"
        onPress={onClose}
        style={[
          styles.backdrop,
          {
            backgroundColor: colors.overlayBackdrop,
            padding: layout.modalBackdropPadding,
          },
        ]}>
        <Pressable
          onPress={(event) => event.stopPropagation()}
          style={[
            styles.dialog,
            {
              backgroundColor: colors.surface,
              borderColor: colors.border,
              maxWidth: layout.modalMaxWidth,
              maxHeight: layout.height * 0.82,
              padding: layout.modalCardPadding,
            },
          ]}>
          {content ? (
            <>
              <View style={styles.header}>
                <View style={styles.headerCopy}>
                  <AppText variant="heading" color="textPrimary">
                    {content.title}
                  </AppText>
                  <AppText variant="caption" color="textMuted">
                    BinRo PG · Version {content.version}
                  </AppText>
                </View>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Close ${content.title}`}
                  hitSlop={8}
                  onPress={onClose}
                  style={({ pressed }) => [
                    styles.closeButton,
                    {
                      backgroundColor: pressed
                        ? colors.surfaceSubtle
                        : 'transparent',
                    },
                  ]}>
                  <AppIcon name="close" size="md" color={colors.textSecondary} />
                </Pressable>
              </View>

              <ScrollView
                style={styles.scrollArea}
                contentContainerStyle={styles.scrollContent}
                showsVerticalScrollIndicator={false}>
                <AppText variant="body" color="textSecondary">
                  {content.summary}
                </AppText>
                {content.sections.map((section) => (
                  <View key={section.heading} style={styles.sectionBlock}>
                    <AppText variant="label" color="textPrimary">
                      {section.heading}
                    </AppText>
                    <AppText variant="body" color="textSecondary">
                      {section.body}
                    </AppText>
                  </View>
                ))}
              </ScrollView>

              <AppButton label="Close" fullWidth onPress={onClose} />
            </>
          ) : null}
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  dialog: {
    width: '100%',
    borderRadius: Radii.xl,
    borderWidth: LayoutConstants.borderWidth,
    gap: Spacing.md,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  headerCopy: {
    flex: 1,
    gap: Spacing.xxs,
  },
  closeButton: {
    width: 36,
    height: 36,
    borderRadius: Radii.full,
    justifyContent: 'center',
    alignItems: 'center',
  },
  scrollArea: {
    flexGrow: 0,
  },
  scrollContent: {
    gap: Spacing.md,
    paddingBottom: Spacing.xs,
  },
  sectionBlock: {
    gap: Spacing.xs,
  },
});
