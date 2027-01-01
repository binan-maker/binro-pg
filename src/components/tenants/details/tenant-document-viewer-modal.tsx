import { Image } from 'expo-image';
import {
  ArrowLeft,
  ExternalLink,
  FileText,
  ImageIcon,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react-native';
import { createElement, type ComponentType } from 'react';
import {
  Linking,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Colors, Radius, Spacing } from '@/constants/theme';
import { resolveTenantDocumentUri } from '@/lib/tenant-document-storage';
import {
  formatDocumentExtensionLabel,
  formatDocumentFileSize,
  getOtherCategoryLabel,
} from '@/lib/tenant-documents';
import type { TenantDocumentRecord } from '@/types/tenants';

type WebViewComponentProps = {
  source: { uri: string };
  style?: object;
  originWhitelist?: string[];
};

let cachedWebView: ComponentType<WebViewComponentProps> | null | undefined;
function getOptionalWebView(): ComponentType<WebViewComponentProps> | null {
  if (Platform.OS === 'web') return null;
  if (cachedWebView !== undefined) return cachedWebView;
  try {
    // Optional dependency so native builds without react-native-webview still compile cleanly.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require('react-native-webview') as { WebView?: ComponentType<WebViewComponentProps> };
    cachedWebView = mod.WebView ?? null;
    return cachedWebView;
  } catch {
    cachedWebView = null;
    return null;
  }
}

type TenantDocumentViewerModalProps = {
  document: TenantDocumentRecord | null;
  onClose: () => void;
  onReplace: (doc: TenantDocumentRecord) => void;
  onRemove: (doc: TenantDocumentRecord) => void;
  onError: (title: string, message: string) => void;
};

export function TenantDocumentViewerModal({
  document,
  onClose,
  onReplace,
  onRemove,
  onError,
}: TenantDocumentViewerModalProps) {
  if (!document) {
    return null;
  }

  const resolvedUri = resolveTenantDocumentUri(document.uri);
  const extLabel = formatDocumentExtensionLabel(document.fileName, document.fileType);
  const sizeLabel = formatDocumentFileSize(document.sizeBytes);
  const metaParts = [
    document.category === 'other' && document.otherCategory
      ? getOtherCategoryLabel(document.otherCategory)
      : null,
    extLabel,
    sizeLabel || null,
  ].filter(Boolean);

  const NativeWebView = document.fileType === 'pdf' ? getOptionalWebView() : null;

  const handleOpenExternal = async () => {
    if (!resolvedUri) {
      onError('File Unavailable', 'This document file could not be found on the device.');
      return;
    }
    try {
      const supported = await Linking.canOpenURL(resolvedUri);
      if (!supported) {
        onError('Cannot Open PDF', 'No compatible PDF viewer was found on this device.');
        return;
      }
      await Linking.openURL(resolvedUri);
    } catch {
      onError('Cannot Open PDF', 'Unable to open this PDF right now. Please try again.');
    }
  };

  return (
    <Modal
      visible={document !== null}
      animationType="slide"
      presentationStyle="fullScreen"
      statusBarTranslucent
      onRequestClose={onClose}>
      <SafeAreaView edges={['top', 'left', 'right', 'bottom']} style={styles.safeArea}>
        {/* Header */}
        <View style={styles.header}>
          <Pressable
            onPress={onClose}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel="Back to Tenant Details"
            style={({ pressed }) => [styles.iconBtn, pressed && styles.pressed]}>
            <ArrowLeft size={21} color={Colors.light.text} strokeWidth={2.1} />
          </Pressable>

          <View style={styles.headerTextWrap}>
            <Text style={styles.headerTitle} numberOfLines={1}>
              {document.displayName}
            </Text>
            <Text style={styles.headerMeta} numberOfLines={1}>
              {metaParts.join(' · ')}
            </Text>
          </View>

          <View style={styles.typePill}>
            <Text style={styles.typePillText}>{extLabel}</Text>
          </View>

          <Pressable
            onPress={onClose}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel="Close viewer"
            style={({ pressed }) => [styles.closeBtn, pressed && styles.pressed]}>
            <X size={18} color={Colors.light.textSecondary} strokeWidth={2.2} />
          </Pressable>
        </View>

        {/* Body */}
        <View style={styles.body}>
          {!resolvedUri ? (
            <View style={styles.fallbackCard}>
              <View style={styles.fallbackIconWrap}>
                {document.fileType === 'pdf' ? (
                  <FileText size={32} color={Colors.light.primary} strokeWidth={1.7} />
                ) : (
                  <ImageIcon size={32} color={Colors.light.primary} strokeWidth={1.7} />
                )}
              </View>
              <Text style={styles.fallbackTitle}>Document unavailable</Text>
              <Text style={styles.fallbackText}>
                The saved file for “{document.fileName}” could not be loaded on this device. Use Replace to upload it again.
              </Text>
            </View>
          ) : document.fileType === 'image' ? (
            <View style={styles.imageCanvas}>
              <Image
                source={{ uri: resolvedUri }}
                contentFit="contain"
                style={styles.previewImage}
                accessibilityLabel={document.displayName}
              />
            </View>
          ) : Platform.OS === 'web' ? (
            <View style={styles.pdfFrameWrap}>
              {createElement('iframe', {
                src: resolvedUri,
                title: document.displayName,
                style: {
                  width: '100%',
                  height: '100%',
                  border: 'none',
                  backgroundColor: Colors.light.background,
                },
              })}
            </View>
          ) : NativeWebView ? (
            <NativeWebView
              source={{ uri: resolvedUri }}
              style={styles.nativeWebView}
              originWhitelist={['*']}
            />
          ) : (
            <View style={styles.fallbackCard}>
              <View style={styles.fallbackIconWrap}>
                <FileText size={34} color={Colors.light.primary} strokeWidth={1.7} />
              </View>
              <Text style={styles.fallbackTitle}>{document.displayName}</Text>
              <Text style={styles.fallbackFileName} numberOfLines={2}>
                {document.fileName}
              </Text>
              <Text style={styles.fallbackText}>
                {sizeLabel ? `${sizeLabel} · ` : ''}PDF document saved locally for this tenant. Open it directly in your device viewer.
              </Text>
              <Pressable
                onPress={() => void handleOpenExternal()}
                accessibilityRole="button"
                accessibilityLabel={`Open ${document.displayName} PDF`}
                style={({ pressed }) => [styles.primaryBtn, pressed && styles.pressed]}>
                <ExternalLink size={17} color={Colors.light.surface} strokeWidth={2.1} />
                <Text style={styles.primaryBtnText}>Open PDF</Text>
              </Pressable>
            </View>
          )}
        </View>

        {/* Bottom info & action bar */}
        <View style={styles.footer}>
          <Text style={styles.footerFileName} numberOfLines={1}>
            {document.fileName}
          </Text>
          <View style={styles.footerActions}>
            <Pressable
              onPress={() => {
                onClose();
                onReplace(document);
              }}
              accessibilityRole="button"
              accessibilityLabel={`Replace ${document.displayName}`}
              style={({ pressed }) => [styles.footerOutlineBtn, pressed && styles.pressed]}>
              <RefreshCw size={15} color={Colors.light.primary} strokeWidth={2.1} />
              <Text style={styles.footerOutlineBtnText}>Replace</Text>
            </Pressable>

            <Pressable
              onPress={() => {
                onClose();
                onRemove(document);
              }}
              accessibilityRole="button"
              accessibilityLabel={`Remove ${document.displayName}`}
              style={({ pressed }) => [styles.footerDangerBtn, pressed && styles.pressed]}>
              <Trash2 size={15} color={Colors.light.expenseText} strokeWidth={2.1} />
              <Text style={styles.footerDangerBtnText}>Remove</Text>
            </Pressable>
          </View>
        </View>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: Colors.light.surface,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: Spacing.three,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: Colors.light.border,
    backgroundColor: Colors.light.surface,
  },
  iconBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: -4,
  },
  headerTextWrap: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  headerTitle: {
    fontSize: 16,
    lineHeight: 20,
    fontWeight: '600',
    color: Colors.light.text,
  },
  headerMeta: {
    fontSize: 12,
    lineHeight: 16,
    color: Colors.light.textSecondary,
  },
  typePill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: Radius.sm,
    backgroundColor: Colors.light.primaryMuted,
    borderWidth: 1,
    borderColor: Colors.light.primaryBorder,
  },
  typePillText: {
    fontSize: 11,
    lineHeight: 14,
    fontWeight: '700',
    color: Colors.light.primary,
  },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: Colors.light.backgroundElement,
    alignItems: 'center',
    justifyContent: 'center',
  },
  body: {
    flex: 1,
    backgroundColor: Colors.light.background,
    padding: Spacing.three,
    justifyContent: 'center',
  },
  imageCanvas: {
    flex: 1,
    backgroundColor: Colors.light.surface,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Colors.light.border,
    overflow: 'hidden',
    padding: Spacing.two,
  },
  previewImage: {
    width: '100%',
    height: '100%',
  },
  pdfFrameWrap: {
    flex: 1,
    backgroundColor: Colors.light.surface,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Colors.light.border,
    overflow: 'hidden',
  },
  nativeWebView: {
    flex: 1,
    borderRadius: Radius.lg,
    backgroundColor: Colors.light.surface,
  },
  fallbackCard: {
    backgroundColor: Colors.light.surface,
    borderRadius: Radius.card,
    borderWidth: 1,
    borderColor: Colors.light.outline,
    paddingHorizontal: Spacing.four,
    paddingVertical: Spacing.five,
    alignItems: 'center',
    gap: 12,
    alignSelf: 'center',
    width: '100%',
    maxWidth: 420,
  },
  fallbackIconWrap: {
    width: 68,
    height: 68,
    borderRadius: 18,
    backgroundColor: Colors.light.primaryMuted,
    borderWidth: 1,
    borderColor: Colors.light.primaryBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fallbackTitle: {
    fontSize: 17,
    lineHeight: 22,
    fontWeight: '600',
    color: Colors.light.text,
    textAlign: 'center',
  },
  fallbackFileName: {
    fontSize: 13.5,
    lineHeight: 19,
    fontWeight: '500',
    color: Colors.light.primary,
    textAlign: 'center',
  },
  fallbackText: {
    fontSize: 13.5,
    lineHeight: 20,
    color: Colors.light.textSecondary,
    textAlign: 'center',
  },
  primaryBtn: {
    marginTop: 6,
    minHeight: 46,
    paddingHorizontal: 22,
    borderRadius: Radius.md,
    backgroundColor: Colors.light.primary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  primaryBtnText: {
    fontSize: 14.5,
    fontWeight: '600',
    color: Colors.light.surface,
  },
  footer: {
    borderTopWidth: 1,
    borderTopColor: Colors.light.border,
    backgroundColor: Colors.light.surface,
    paddingHorizontal: Spacing.three,
    paddingVertical: 12,
    gap: 10,
  },
  footerFileName: {
    fontSize: 12.5,
    lineHeight: 17,
    color: Colors.light.textMuted,
    textAlign: 'center',
  },
  footerActions: {
    flexDirection: 'row',
    gap: 10,
  },
  footerOutlineBtn: {
    flex: 1,
    minHeight: 44,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.light.primaryBorder,
    backgroundColor: Colors.light.primaryMuted,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
  },
  footerOutlineBtnText: {
    fontSize: 14,
    fontWeight: '600',
    color: Colors.light.primary,
  },
  footerDangerBtn: {
    flex: 1,
    minHeight: 44,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.light.expenseBorder,
    backgroundColor: Colors.light.expenseMuted,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
  },
  footerDangerBtnText: {
    fontSize: 14,
    fontWeight: '600',
    color: Colors.light.expenseText,
  },
  pressed: {
    opacity: 0.72,
  },
});
