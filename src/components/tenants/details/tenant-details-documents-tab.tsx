import { Image } from 'expo-image';
import {
  CheckCircle2,
  FileBadge,
  FileSignature,
  FileText,
  Files,
  Plus,
  RefreshCw,
  Trash2,
} from 'lucide-react-native';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { TenantConfirmModal } from '@/components/tenants/details/tenant-details-modals';
import {
  IdProofUploadSheet,
  OtherDocumentUploadSheet,
  RentalAgreementUploadSheet,
} from '@/components/tenants/details/tenant-document-sheets';
import { TenantDocumentViewerModal } from '@/components/tenants/details/tenant-document-viewer-modal';
import { Colors, Radius, Spacing } from '@/constants/theme';
import {
  deleteTenantDocument,
  loadAllDocumentsForScope,
  resolveDocumentScopeId,
  resolveTenantDocumentUri,
  saveOrReplaceTenantDocument,
  type SelectedDocumentFile,
} from '@/lib/tenant-document-storage';
import {
  formatDocumentExtensionLabel,
  formatDocumentFileSize,
  getOtherCategoryLabel,
  groupDocumentsForTenant,
} from '@/lib/tenant-documents';
import type {
  TenantDocumentRecord,
  TenantIdProofType,
  TenantOtherDocumentCategory,
} from '@/types/tenants';

export type TenantDocumentSectionKey =
  | 'aadhaar_card'
  | 'agreement_pdf'
  | 'other_documents';

type TenantDetailsDocumentsTabProps = {
  tenantId: string;
  ownerId?: string | null;
  isDemoMode?: boolean;
  onNotice?: (notice: { title: string; message: string; note?: string }) => void;
};

type DocumentRowCardProps = {
  icon: ReactNode;
  title: string;
  subtitle: string;
  actionLabel: 'Upload' | 'View';
  actionVariant: 'outline' | 'primary';
  onPressAction: () => void;
  onPressRow?: () => void;
  footer?: ReactNode;
};

function DocumentRowCard({
  icon,
  title,
  subtitle,
  actionLabel,
  actionVariant,
  onPressAction,
  onPressRow,
  footer,
}: DocumentRowCardProps) {
  const rowContent = (
    <View style={styles.cardMainRow}>
      <View style={styles.iconTile}>{icon}</View>
      <View style={styles.cardText}>
        <Text style={styles.cardTitle} numberOfLines={1}>
          {title}
        </Text>
        <Text style={styles.cardSubtitle} numberOfLines={1}>
          {subtitle}
        </Text>
      </View>
      <Pressable
        onPress={onPressAction}
        accessibilityRole="button"
        accessibilityLabel={`${actionLabel} ${title}`}
        style={({ pressed }) => [
          styles.actionBtn,
          actionVariant === 'primary' ? styles.actionBtnPrimary : styles.actionBtnOutline,
          pressed && styles.pressed,
        ]}>
        <Text
          style={[
            styles.actionBtnText,
            actionVariant === 'primary' ? styles.actionBtnTextPrimary : styles.actionBtnTextOutline,
          ]}>
          {actionLabel}
        </Text>
      </Pressable>
    </View>
  );

  return (
    <View style={styles.card}>
      {onPressRow ? (
        <Pressable
          onPress={onPressRow}
          accessibilityRole="button"
          accessibilityLabel={`Open ${title}`}
          style={({ pressed }) => [pressed && styles.pressedSubtle]}>
          {rowContent}
        </Pressable>
      ) : (
        rowContent
      )}
      {footer ? <View style={styles.cardFooter}>{footer}</View> : null}
    </View>
  );
}

function DocumentIconPreview({
  doc,
  fallbackIcon,
}: {
  doc: TenantDocumentRecord;
  fallbackIcon: ReactNode;
}) {
  if (doc.fileType === 'image') {
    const uri = resolveTenantDocumentUri(doc.uri);
    if (uri) {
      return (
        <Image
          source={{ uri }}
          contentFit="cover"
          style={styles.thumbImage}
          accessibilityLabel={doc.displayName}
        />
      );
    }
  }
  if (doc.fileType === 'pdf') {
    return (
      <View style={styles.pdfTileInner}>
        <FileText size={21} color={Colors.light.primary} strokeWidth={1.9} />
        <Text style={styles.pdfTileLabel}>PDF</Text>
      </View>
    );
  }
  return <>{fallbackIcon}</>;
}

function DocumentManageBar({
  doc,
  onReplace,
  onRemove,
}: {
  doc: TenantDocumentRecord;
  onReplace: () => void;
  onRemove: () => void;
}) {
  const extLabel = formatDocumentExtensionLabel(doc.fileName, doc.fileType);
  const sizeLabel = formatDocumentFileSize(doc.sizeBytes);

  return (
    <View style={styles.manageBar}>
      <Text style={styles.manageFileMeta} numberOfLines={1}>
        {extLabel}
        {sizeLabel ? ` · ${sizeLabel}` : ''}
      </Text>
      <View style={styles.manageActions}>
        <Pressable
          onPress={onReplace}
          hitSlop={6}
          accessibilityRole="button"
          accessibilityLabel={`Replace ${doc.displayName}`}
          style={({ pressed }) => [styles.manageBtn, pressed && styles.pressed]}>
          <RefreshCw size={13} color={Colors.light.primary} strokeWidth={2.1} />
          <Text style={styles.manageBtnText}>Replace</Text>
        </Pressable>
        <View style={styles.manageDivider} />
        <Pressable
          onPress={onRemove}
          hitSlop={6}
          accessibilityRole="button"
          accessibilityLabel={`Remove ${doc.displayName}`}
          style={({ pressed }) => [styles.manageBtn, pressed && styles.pressed]}>
          <Trash2 size={13} color={Colors.light.expenseText} strokeWidth={2.1} />
          <Text style={styles.manageBtnDeleteText}>Remove</Text>
        </Pressable>
      </View>
    </View>
  );
}

/**
 * Redesigned Tenant Details Documents section following the reference layout:
 *   1. ID PROOF (Any Govt ID)
 *   2. RENTAL AGREEMENT (PDF)
 *   3. OTHER DOCUMENTS (PDF or image)
 *
 * Uses strictly BinRo design tokens (white surface, BinRo blue accent, subtle borders).
 * Intentionally omits any police/policy verification banner or verification workflow.
 */
export function TenantDetailsDocumentsTab({
  tenantId,
  ownerId,
  isDemoMode = false,
  onNotice,
}: TenantDetailsDocumentsTabProps) {
  const scopeId = useMemo(
    () => resolveDocumentScopeId(ownerId, isDemoMode),
    [ownerId, isDemoMode]
  );

  const [allDocuments, setAllDocuments] = useState<TenantDocumentRecord[]>(() =>
    loadAllDocumentsForScope(scopeId)
  );
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const statusTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Sheet & modal states
  const [idProofSheetOpen, setIdProofSheetOpen] = useState(false);
  const [agreementSheetOpen, setAgreementSheetOpen] = useState(false);
  const [otherSheetOpen, setOtherSheetOpen] = useState(false);
  const [editingOtherDoc, setEditingOtherDoc] = useState<TenantDocumentRecord | null>(null);
  const [viewingDoc, setViewingDoc] = useState<TenantDocumentRecord | null>(null);
  const [confirmRemoveDoc, setConfirmRemoveDoc] = useState<TenantDocumentRecord | null>(null);

  useEffect(() => {
    setAllDocuments(loadAllDocumentsForScope(scopeId));
  }, [scopeId, tenantId]);

  useEffect(() => {
    return () => {
      if (statusTimerRef.current) {
        clearTimeout(statusTimerRef.current);
      }
    };
  }, []);

  const showSuccessFeedback = useCallback((message: string) => {
    setStatusMessage(message);
    if (statusTimerRef.current) {
      clearTimeout(statusTimerRef.current);
    }
    statusTimerRef.current = setTimeout(() => {
      setStatusMessage(null);
      statusTimerRef.current = null;
    }, 3200);
  }, []);

  const grouped = useMemo(
    () => groupDocumentsForTenant(allDocuments, tenantId),
    [allDocuments, tenantId]
  );

  const handleSaveIdProof = useCallback(
    async (payload: {
      idProofType: TenantIdProofType;
      displayName: string;
      file: SelectedDocumentFile;
      existingDocumentId?: string;
    }): Promise<{ ok: true } | { ok: false; errorMessage: string }> => {
      const result = await saveOrReplaceTenantDocument({
        scopeId,
        ownerId: ownerId ?? undefined,
        tenantId,
        category: 'id_proof',
        existingDocumentId: payload.existingDocumentId,
        idProofType: payload.idProofType,
        displayName: payload.displayName,
        file: payload.file,
      });
      if (!result.ok) {
        return { ok: false, errorMessage: result.errorMessage };
      }
      setAllDocuments(result.allDocuments);
      showSuccessFeedback(
        payload.existingDocumentId
          ? `${payload.displayName} replaced successfully.`
          : `${payload.displayName} uploaded successfully.`
      );
      return { ok: true };
    },
    [ownerId, scopeId, showSuccessFeedback, tenantId]
  );

  const handleSaveAgreement = useCallback(
    async (payload: {
      file: SelectedDocumentFile;
      existingDocumentId?: string;
    }): Promise<{ ok: true } | { ok: false; errorMessage: string }> => {
      const result = await saveOrReplaceTenantDocument({
        scopeId,
        ownerId: ownerId ?? undefined,
        tenantId,
        category: 'rental_agreement',
        existingDocumentId: payload.existingDocumentId,
        displayName: 'Agreement PDF',
        file: payload.file,
      });
      if (!result.ok) {
        return { ok: false, errorMessage: result.errorMessage };
      }
      setAllDocuments(result.allDocuments);
      showSuccessFeedback(
        payload.existingDocumentId
          ? 'Rental agreement replaced successfully.'
          : 'Rental agreement uploaded successfully.'
      );
      return { ok: true };
    },
    [ownerId, scopeId, showSuccessFeedback, tenantId]
  );

  const handleSaveOtherDocument = useCallback(
    async (payload: {
      displayName: string;
      otherCategory: TenantOtherDocumentCategory;
      file: SelectedDocumentFile;
      existingDocumentId?: string;
    }): Promise<{ ok: true } | { ok: false; errorMessage: string }> => {
      const result = await saveOrReplaceTenantDocument({
        scopeId,
        ownerId: ownerId ?? undefined,
        tenantId,
        category: 'other',
        existingDocumentId: payload.existingDocumentId,
        otherCategory: payload.otherCategory,
        displayName: payload.displayName,
        file: payload.file,
      });
      if (!result.ok) {
        return { ok: false, errorMessage: result.errorMessage };
      }
      setAllDocuments(result.allDocuments);
      showSuccessFeedback(
        payload.existingDocumentId
          ? `${payload.displayName} replaced successfully.`
          : `${payload.displayName} uploaded successfully.`
      );
      return { ok: true };
    },
    [ownerId, scopeId, showSuccessFeedback, tenantId]
  );

  const handleReplaceFromViewer = useCallback((doc: TenantDocumentRecord) => {
    if (doc.category === 'id_proof') {
      setIdProofSheetOpen(true);
    } else if (doc.category === 'rental_agreement') {
      setAgreementSheetOpen(true);
    } else {
      setEditingOtherDoc(doc);
      setOtherSheetOpen(true);
    }
  }, []);

  const handleConfirmRemove = useCallback(() => {
    if (!confirmRemoveDoc) return;
    const target = confirmRemoveDoc;
    setConfirmRemoveDoc(null);

    const result = deleteTenantDocument({
      scopeId,
      tenantId,
      documentId: target.id,
    });
    if (!result.ok) {
      onNotice?.({
        title: 'Could Not Remove Document',
        message: result.errorMessage,
      });
      return;
    }
    setAllDocuments(result.allDocuments);
    showSuccessFeedback(`${target.displayName} removed.`);
  }, [confirmRemoveDoc, onNotice, scopeId, showSuccessFeedback, tenantId]);

  const { idProof, rentalAgreement, otherDocuments } = grouped;

  return (
    <View style={styles.container}>
      {/* Section Heading */}
      <View style={styles.headingBlock}>
        <Text style={styles.pageHeading}>Documents</Text>
        <Text style={styles.pageSubheading}>Upload and view PDF, JPG, or PNG files</Text>
      </View>

      {/* Inline Upload / Action Success Feedback */}
      {statusMessage ? (
        <View style={styles.successBanner} accessibilityLiveRegion="polite">
          <CheckCircle2 size={17} color={Colors.light.successText} strokeWidth={2.2} />
          <Text style={styles.successBannerText} numberOfLines={2}>
            {statusMessage}
          </Text>
        </View>
      ) : null}

      {/* 1. ID PROOF */}
      <View style={styles.section}>
        <Text style={styles.sectionLabel}>ID PROOF (Any Govt ID)</Text>
        {idProof ? (
          <DocumentRowCard
            icon={
              <DocumentIconPreview
                doc={idProof}
                fallbackIcon={
                  <FileBadge size={24} color={Colors.light.primary} strokeWidth={1.8} />
                }
              />
            }
            title={idProof.displayName}
            subtitle={idProof.fileName}
            actionLabel="View"
            actionVariant="primary"
            onPressAction={() => setViewingDoc(idProof)}
            onPressRow={() => setViewingDoc(idProof)}
            footer={
              <DocumentManageBar
                doc={idProof}
                onReplace={() => setIdProofSheetOpen(true)}
                onRemove={() => setConfirmRemoveDoc(idProof)}
              />
            }
          />
        ) : (
          <DocumentRowCard
            icon={<FileBadge size={24} color={Colors.light.primary} strokeWidth={1.8} />}
            title="ID Proof"
            subtitle="Aadhaar, PAN, Voter ID, Passport & more"
            actionLabel="Upload"
            actionVariant="outline"
            onPressAction={() => setIdProofSheetOpen(true)}
          />
        )}
      </View>

      {/* 2. RENTAL AGREEMENT */}
      <View style={styles.section}>
        <Text style={styles.sectionLabel}>RENTAL AGREEMENT</Text>
        {rentalAgreement ? (
          <DocumentRowCard
            icon={
              <DocumentIconPreview
                doc={rentalAgreement}
                fallbackIcon={
                  <FileSignature size={24} color={Colors.light.primary} strokeWidth={1.8} />
                }
              />
            }
            title={rentalAgreement.displayName}
            subtitle={rentalAgreement.fileName}
            actionLabel="View"
            actionVariant="primary"
            onPressAction={() => setViewingDoc(rentalAgreement)}
            onPressRow={() => setViewingDoc(rentalAgreement)}
            footer={
              <DocumentManageBar
                doc={rentalAgreement}
                onReplace={() => setAgreementSheetOpen(true)}
                onRemove={() => setConfirmRemoveDoc(rentalAgreement)}
              />
            }
          />
        ) : (
          <DocumentRowCard
            icon={<FileSignature size={24} color={Colors.light.primary} strokeWidth={1.8} />}
            title="Agreement PDF"
            subtitle="Signed rental agreement (PDF)"
            actionLabel="Upload"
            actionVariant="outline"
            onPressAction={() => setAgreementSheetOpen(true)}
          />
        )}
      </View>

      {/* 3. OTHER DOCUMENTS */}
      <View style={styles.section}>
        <View style={styles.sectionHeaderRow}>
          <Text style={styles.sectionLabel}>OTHER DOCUMENTS</Text>
          {otherDocuments.length > 0 ? (
            <Pressable
              onPress={() => {
                setEditingOtherDoc(null);
                setOtherSheetOpen(true);
              }}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Add another document"
              style={({ pressed }) => [styles.inlineAddBtn, pressed && styles.pressed]}>
              <Plus size={14} color={Colors.light.primary} strokeWidth={2.4} />
              <Text style={styles.inlineAddBtnText}>Add</Text>
            </Pressable>
          ) : null}
        </View>

        {otherDocuments.length === 0 ? (
          <DocumentRowCard
            icon={<Files size={24} color={Colors.light.primary} strokeWidth={1.8} />}
            title="Other Documents"
            subtitle="Any other ID or supporting proof"
            actionLabel="Upload"
            actionVariant="outline"
            onPressAction={() => {
              setEditingOtherDoc(null);
              setOtherSheetOpen(true);
            }}
          />
        ) : (
          <View style={styles.docsList}>
            {otherDocuments.map((doc) => {
              const catLabel = getOtherCategoryLabel(doc.otherCategory);
              return (
                <DocumentRowCard
                  key={doc.id}
                  icon={
                    <DocumentIconPreview
                      doc={doc}
                      fallbackIcon={
                        <Files size={24} color={Colors.light.primary} strokeWidth={1.8} />
                      }
                    />
                  }
                  title={doc.displayName}
                  subtitle={`${catLabel} · ${doc.fileName}`}
                  actionLabel="View"
                  actionVariant="primary"
                  onPressAction={() => setViewingDoc(doc)}
                  onPressRow={() => setViewingDoc(doc)}
                  footer={
                    <DocumentManageBar
                      doc={doc}
                      onReplace={() => {
                        setEditingOtherDoc(doc);
                        setOtherSheetOpen(true);
                      }}
                      onRemove={() => setConfirmRemoveDoc(doc)}
                    />
                  }
                />
              );
            })}

            <Pressable
              onPress={() => {
                setEditingOtherDoc(null);
                setOtherSheetOpen(true);
              }}
              accessibilityRole="button"
              accessibilityLabel="Upload another document"
              style={({ pressed }) => [styles.addMoreRow, pressed && styles.pressed]}>
              <Plus size={17} color={Colors.light.primary} strokeWidth={2.2} />
              <Text style={styles.addMoreText}>Add another document</Text>
            </Pressable>
          </View>
        )}
      </View>

      {/* Upload / Replace Sheets */}
      <IdProofUploadSheet
        visible={idProofSheetOpen}
        existingDocument={idProof}
        onClose={() => setIdProofSheetOpen(false)}
        onSave={handleSaveIdProof}
      />

      <RentalAgreementUploadSheet
        visible={agreementSheetOpen}
        existingDocument={rentalAgreement}
        onClose={() => setAgreementSheetOpen(false)}
        onSave={handleSaveAgreement}
      />

      <OtherDocumentUploadSheet
        visible={otherSheetOpen}
        existingDocument={editingOtherDoc}
        onClose={() => {
          setOtherSheetOpen(false);
          setEditingOtherDoc(null);
        }}
        onSave={handleSaveOtherDocument}
      />

      {/* In-App Document Viewer */}
      <TenantDocumentViewerModal
        document={viewingDoc}
        onClose={() => setViewingDoc(null)}
        onReplace={handleReplaceFromViewer}
        onRemove={(doc) => setConfirmRemoveDoc(doc)}
        onError={(title, message) => onNotice?.({ title, message })}
      />

      {/* Remove Confirmation Modal (reused existing BinRo dialog) */}
      <TenantConfirmModal
        visible={confirmRemoveDoc !== null}
        title="Remove Document?"
        message={
          confirmRemoveDoc
            ? `Remove “${confirmRemoveDoc.displayName}” (${confirmRemoveDoc.fileName}) from this tenant's documents?`
            : ''
        }
        confirmLabel="Remove"
        destructive
        onCancel={() => setConfirmRemoveDoc(null)}
        onConfirm={handleConfirmRemove}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: 20,
    paddingBottom: Spacing.two,
  },
  headingBlock: {
    gap: 2,
  },
  pageHeading: {
    fontSize: 18,
    lineHeight: 23,
    fontWeight: '600',
    color: Colors.light.text,
    letterSpacing: -0.2,
  },
  pageSubheading: {
    fontSize: 13,
    lineHeight: 18,
    color: Colors.light.textSecondary,
  },
  successBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.light.successBorder,
    backgroundColor: Colors.light.successMuted,
    paddingHorizontal: 13,
    paddingVertical: 10,
  },
  successBannerText: {
    flex: 1,
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '500',
    color: Colors.light.successText,
  },
  section: {
    gap: 10,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sectionLabel: {
    fontSize: 12.5,
    lineHeight: 17,
    fontWeight: '700',
    letterSpacing: 0.4,
    color: Colors.light.textSecondary,
  },
  inlineAddBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: Radius.sm,
    backgroundColor: Colors.light.primaryMuted,
  },
  inlineAddBtnText: {
    fontSize: 12.5,
    lineHeight: 16,
    fontWeight: '600',
    color: Colors.light.primary,
  },
  docsList: {
    gap: 10,
  },
  card: {
    backgroundColor: Colors.light.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.light.outline,
    overflow: 'hidden',
  },
  cardMainRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingHorizontal: 14,
    paddingVertical: 14,
  },
  iconTile: {
    width: 52,
    height: 52,
    borderRadius: 12,
    backgroundColor: Colors.light.primaryMuted,
    borderWidth: 1,
    borderColor: Colors.light.primaryBorder,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    flexShrink: 0,
  },
  thumbImage: {
    width: '100%',
    height: '100%',
  },
  pdfTileInner: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 1,
  },
  pdfTileLabel: {
    fontSize: 9.5,
    lineHeight: 11,
    fontWeight: '700',
    color: Colors.light.primary,
    letterSpacing: 0.3,
  },
  cardText: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  cardTitle: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '600',
    color: Colors.light.text,
  },
  cardSubtitle: {
    fontSize: 13,
    lineHeight: 18,
    color: Colors.light.textSecondary,
  },
  actionBtn: {
    minWidth: 84,
    minHeight: 38,
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  actionBtnOutline: {
    borderWidth: 1,
    borderColor: Colors.light.borderStrong,
    backgroundColor: Colors.light.surface,
  },
  actionBtnPrimary: {
    borderWidth: 1,
    borderColor: Colors.light.primary,
    backgroundColor: Colors.light.primary,
  },
  actionBtnText: {
    fontSize: 13.5,
    lineHeight: 18,
    fontWeight: '600',
  },
  actionBtnTextOutline: {
    color: Colors.light.primary,
  },
  actionBtnTextPrimary: {
    color: Colors.light.surface,
  },
  cardFooter: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: Colors.light.border,
    backgroundColor: Colors.light.background,
    paddingHorizontal: 14,
    paddingVertical: 9,
  },
  manageBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  manageFileMeta: {
    flex: 1,
    minWidth: 0,
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '500',
    color: Colors.light.textMuted,
  },
  manageActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    flexShrink: 0,
  },
  manageBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingVertical: 2,
  },
  manageBtnText: {
    fontSize: 12.5,
    lineHeight: 16,
    fontWeight: '600',
    color: Colors.light.primary,
  },
  manageBtnDeleteText: {
    fontSize: 12.5,
    lineHeight: 16,
    fontWeight: '600',
    color: Colors.light.expenseText,
  },
  manageDivider: {
    width: 1,
    height: 14,
    backgroundColor: Colors.light.borderStrong,
  },
  addMoreRow: {
    minHeight: 46,
    borderRadius: 14,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: Colors.light.primaryBorder,
    backgroundColor: Colors.light.primaryMuted,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
  },
  addMoreText: {
    fontSize: 13.5,
    lineHeight: 18,
    fontWeight: '600',
    color: Colors.light.primary,
  },
  pressed: {
    opacity: 0.72,
  },
  pressedSubtle: {
    opacity: 0.88,
  },
});
