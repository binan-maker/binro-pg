import { Image } from 'expo-image';
import { ImageIcon, X } from 'lucide-react-native';
import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Colors, Spacing } from '@/constants/theme';
import {
  formatFileSize,
  resolveSupportAttachmentUri,
} from '@/lib/support-attachments';
import type { SupportAttachment } from '@/types/profile-support';

type SupportAttachmentStripProps = {
  attachments: readonly SupportAttachment[];
  onRemove?: (attachmentId: string) => void;
  compact?: boolean;
};

export function SupportAttachmentStrip({
  attachments,
  onRemove,
  compact = false,
}: SupportAttachmentStripProps) {
  const [previewItem, setPreviewItem] = useState<SupportAttachment | null>(null);

  if (attachments.length === 0) return null;

  const previewUri = previewItem ? resolveSupportAttachmentUri(previewItem.uri) : undefined;

  return (
    <>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.row}>
        {attachments.map((att) => {
          const uri = resolveSupportAttachmentUri(att.uri);
          return (
            <View
              key={att.id}
              style={[styles.card, compact && styles.cardCompact]}>
              <Pressable
                onPress={() => setPreviewItem(att)}
                accessibilityRole="button"
                accessibilityLabel={`Preview ${att.name}`}
                style={styles.thumbPressable}>
                {uri ? (
                  <Image
                    source={{ uri }}
                    contentFit="cover"
                    style={[styles.thumb, compact && styles.thumbCompact]}
                  />
                ) : (
                  <View style={[styles.thumbFallback, compact && styles.thumbCompact]}>
                    <ImageIcon size={20} color={Colors.light.textMuted} strokeWidth={1.8} />
                  </View>
                )}
                <View style={styles.meta}>
                  <Text style={styles.fileName} numberOfLines={1}>
                    {att.name}
                  </Text>
                  <Text style={styles.fileSize}>{formatFileSize(att.sizeBytes)}</Text>
                </View>
              </Pressable>

              {onRemove ? (
                <Pressable
                  onPress={() => onRemove(att.id)}
                  hitSlop={6}
                  accessibilityRole="button"
                  accessibilityLabel={`Remove ${att.name}`}
                  style={({ pressed }) => [styles.removeBtn, pressed && styles.pressed]}>
                  <X size={13} color={Colors.light.surface} strokeWidth={2.5} />
                </Pressable>
              ) : null}
            </View>
          );
        })}
      </ScrollView>

      <Modal
        visible={previewItem !== null}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={() => setPreviewItem(null)}>
        <View style={styles.previewBackdrop}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => setPreviewItem(null)}
            accessibilityLabel="Close image preview"
          />
          <View style={styles.previewCard}>
            <View style={styles.previewHeader}>
              <Text style={styles.previewTitle} numberOfLines={1}>
                {previewItem?.name ?? 'Attachment'}
              </Text>
              <Pressable
                onPress={() => setPreviewItem(null)}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Close preview"
                style={styles.previewCloseBtn}>
                <X size={18} color={Colors.light.text} strokeWidth={2.2} />
              </Pressable>
            </View>
            {previewUri ? (
              <Image
                source={{ uri: previewUri }}
                contentFit="contain"
                style={styles.previewImage}
              />
            ) : (
              <View style={styles.previewMissing}>
                <ImageIcon size={36} color={Colors.light.textMuted} strokeWidth={1.6} />
                <Text style={styles.previewMissingText}>
                  Attachment file is unavailable on this device.
                </Text>
              </View>
            )}
            <Text style={styles.previewFooter}>
              {formatFileSize(previewItem?.sizeBytes)} • {previewItem?.mimeType ?? 'image'}
            </Text>
          </View>
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  row: {
    gap: 10,
    paddingVertical: 2,
  },
  card: {
    width: 146,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.light.border,
    backgroundColor: Colors.light.surface,
    overflow: 'hidden',
    position: 'relative',
  },
  cardCompact: {
    width: 132,
  },
  thumbPressable: {
    width: '100%',
  },
  thumb: {
    width: '100%',
    height: 90,
    backgroundColor: Colors.light.backgroundElement,
  },
  thumbCompact: {
    height: 76,
  },
  thumbFallback: {
    width: '100%',
    height: 90,
    backgroundColor: Colors.light.backgroundElement,
    alignItems: 'center',
    justifyContent: 'center',
  },
  meta: {
    paddingHorizontal: 8,
    paddingVertical: 6,
    gap: 1,
  },
  fileName: {
    fontSize: 12,
    fontWeight: '600',
    color: Colors.light.text,
  },
  fileSize: {
    fontSize: 11,
    color: Colors.light.textMuted,
  },
  removeBtn: {
    position: 'absolute',
    top: 6,
    right: 6,
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: 'rgba(15, 23, 42, 0.72)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  previewBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.68)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: Spacing.three,
  },
  previewCard: {
    width: '100%',
    maxWidth: 420,
    backgroundColor: Colors.light.surface,
    borderRadius: 18,
    padding: Spacing.three,
    gap: Spacing.two,
  },
  previewHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  previewTitle: {
    flex: 1,
    fontSize: 14.5,
    fontWeight: '600',
    color: Colors.light.text,
  },
  previewCloseBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: Colors.light.backgroundElement,
    alignItems: 'center',
    justifyContent: 'center',
  },
  previewImage: {
    width: '100%',
    height: 320,
    borderRadius: 12,
    backgroundColor: Colors.light.background,
  },
  previewMissing: {
    height: 200,
    borderRadius: 12,
    backgroundColor: Colors.light.background,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 16,
  },
  previewMissingText: {
    fontSize: 13,
    color: Colors.light.textMuted,
    textAlign: 'center',
  },
  previewFooter: {
    fontSize: 12,
    color: Colors.light.textMuted,
    textAlign: 'center',
  },
  pressed: {
    opacity: 0.75,
  },
});
