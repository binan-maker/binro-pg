import {
  Camera,
  Check,
  CheckCircle2,
  FileText,
  Image as ImageIcon,
  Upload,
  X,
} from 'lucide-react-native';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { SheetOverlayModal } from '@/components/ui/sheet-overlay-modal';
import { Colors, Radius, Spacing } from '@/constants/theme';
import {
  captureTenantDocumentFromCamera,
  pickTenantDocumentFromDevice,
  pickTenantDocumentImageFromLibrary,
  type SelectedDocumentFile,
} from '@/lib/tenant-document-storage';
import {
  ID_PROOF_TYPE_OPTIONS,
  OTHER_DOCUMENT_CATEGORY_OPTIONS,
  formatDocumentExtensionLabel,
  formatDocumentFileSize,
  getIdProofLabel,
} from '@/lib/tenant-documents';
import type {
  TenantDocumentRecord,
  TenantIdProofType,
  TenantOtherDocumentCategory,
} from '@/types/tenants';

function SelectedFilePreview({
  file,
  onClear,
}: {
  file: SelectedDocumentFile;
  onClear: () => void;
}) {
  const extLabel = formatDocumentExtensionLabel(file.fileName, file.fileType);
  const sizeLabel = formatDocumentFileSize(file.sizeBytes);

  return (
    <View style={styles.selectedFileCard}>
      <View style={styles.selectedFileIcon}>
        {file.fileType === 'pdf' ? (
          <FileText size={20} color={Colors.light.primary} strokeWidth={2} />
        ) : (
          <ImageIcon size={20} color={Colors.light.primary} strokeWidth={2} />
        )}
      </View>
      <View style={styles.selectedFileText}>
        <Text style={styles.selectedFileName} numberOfLines={1}>
          {file.fileName}
        </Text>
        <Text style={styles.selectedFileMeta}>
          {extLabel}
          {sizeLabel ? ` · ${sizeLabel}` : ''} · Ready to upload
        </Text>
      </View>
      <Pressable
        onPress={onClear}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityLabel="Remove selected file"
        style={({ pressed }) => [styles.clearFileBtn, pressed && styles.pressed]}>
        <X size={15} color={Colors.light.textSecondary} strokeWidth={2.2} />
      </Pressable>
    </View>
  );
}

function FileSourceButtons({
  pdfOnly = false,
  disabled = false,
  onSelectFile,
  onError,
}: {
  pdfOnly?: boolean;
  disabled?: boolean;
  onSelectFile: (file: SelectedDocumentFile) => void;
  onError: (message: string) => void;
}) {
  const [picking, setPicking] = useState<'device' | 'library' | 'camera' | null>(null);

  const handlePickDevice = async () => {
    if (disabled || picking) return;
    setPicking('device');
    try {
      const result = await pickTenantDocumentFromDevice({ pdfOnly });
      if (result.ok) {
        onSelectFile(result.file);
      } else if (!result.cancelled && result.errorMessage) {
        onError(result.errorMessage);
      }
    } finally {
      setPicking(null);
    }
  };

  const handlePickLibrary = async () => {
    if (disabled || picking) return;
    setPicking('library');
    try {
      const result = await pickTenantDocumentImageFromLibrary();
      if (result.ok) {
        onSelectFile(result.file);
      } else if (!result.cancelled && result.errorMessage) {
        onError(result.errorMessage);
      }
    } finally {
      setPicking(null);
    }
  };

  const handleCaptureCamera = async () => {
    if (disabled || picking) return;
    setPicking('camera');
    try {
      const result = await captureTenantDocumentFromCamera();
      if (result.ok) {
        onSelectFile(result.file);
      } else if (!result.cancelled && result.errorMessage) {
        onError(result.errorMessage);
      }
    } finally {
      setPicking(null);
    }
  };

  const busy = disabled || picking !== null;

  return (
    <View style={styles.pickerGroup}>
      <Pressable
        onPress={() => void handlePickDevice()}
        disabled={busy}
        accessibilityRole="button"
        accessibilityLabel={pdfOnly ? 'Choose PDF file' : 'Choose file from device'}
        style={({ pressed }) => [
          styles.chooseFileBtn,
          busy && styles.btnDisabled,
          pressed && !busy && styles.pressed,
        ]}>
        {picking === 'device' ? (
          <ActivityIndicator size="small" color={Colors.light.primary} />
        ) : (
          <Upload size={18} color={Colors.light.primary} strokeWidth={2} />
        )}
        <Text style={styles.chooseFileBtnText}>
          {pdfOnly ? 'Choose PDF from Device' : 'Choose File (PDF, JPG, PNG)'}
        </Text>
      </Pressable>

      {!pdfOnly && Platform.OS !== 'web' ? (
        <View style={styles.nativeSourceRow}>
          <Pressable
            onPress={() => void handlePickLibrary()}
            disabled={busy}
            accessibilityRole="button"
            accessibilityLabel="Choose from Photo Library"
            style={({ pressed }) => [
              styles.sourceBtn,
              busy && styles.btnDisabled,
              pressed && !busy && styles.pressed,
            ]}>
            {picking === 'library' ? (
              <ActivityIndicator size="small" color={Colors.light.textSecondary} />
            ) : (
              <ImageIcon size={16} color={Colors.light.textSecondary} strokeWidth={1.9} />
            )}
            <Text style={styles.sourceBtnText}>Gallery</Text>
          </Pressable>

          <Pressable
            onPress={() => void handleCaptureCamera()}
            disabled={busy}
            accessibilityRole="button"
            accessibilityLabel="Take Photo"
            style={({ pressed }) => [
              styles.sourceBtn,
              busy && styles.btnDisabled,
              pressed && !busy && styles.pressed,
            ]}>
            {picking === 'camera' ? (
              <ActivityIndicator size="small" color={Colors.light.textSecondary} />
            ) : (
              <Camera size={16} color={Colors.light.textSecondary} strokeWidth={1.9} />
            )}
            <Text style={styles.sourceBtnText}>Camera</Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}

/* -------------------------------------------------------------------------- */
/*                           1. ID Proof Upload Sheet                         */
/* -------------------------------------------------------------------------- */

type IdProofUploadSheetProps = {
  visible: boolean;
  existingDocument: TenantDocumentRecord | null;
  onClose: () => void;
  onSave: (payload: {
    idProofType: TenantIdProofType;
    displayName: string;
    file: SelectedDocumentFile;
    existingDocumentId?: string;
  }) => Promise<{ ok: true } | { ok: false; errorMessage: string }>;
};

export function IdProofUploadSheet({
  visible,
  existingDocument,
  onClose,
  onSave,
}: IdProofUploadSheetProps) {
  const insets = useSafeAreaInsets();
  const [selectedType, setSelectedType] = useState<TenantIdProofType>('aadhaar');
  const [customLabel, setCustomLabel] = useState('');
  const [selectedFile, setSelectedFile] = useState<SelectedDocumentFile | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (visible) {
      setSelectedType(existingDocument?.idProofType ?? 'aadhaar');
      setCustomLabel(
        existingDocument?.idProofType === 'other_id' ? existingDocument.displayName : ''
      );
      setSelectedFile(null);
      setError(null);
      setSaving(false);
    }
  }, [visible, existingDocument]);

  const handleSubmit = async () => {
    if (!selectedFile) {
      setError('Please select a PDF, JPG, JPEG, or PNG file to upload.');
      return;
    }
    if (selectedType === 'other_id' && !customLabel.trim()) {
      setError('Please enter a name for the ID proof document.');
      return;
    }

    setError(null);
    setSaving(true);
    try {
      const displayName = getIdProofLabel(selectedType, customLabel);
      const result = await onSave({
        idProofType: selectedType,
        displayName,
        file: selectedFile,
        existingDocumentId: existingDocument?.id,
      });
      if (!result.ok) {
        setError(result.errorMessage);
        return;
      }
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <SheetOverlayModal
      visible={visible}
      onRequestClose={() => {
        if (!saving) onClose();
      }}
      backdropAccessibilityLabel="Close ID proof upload"
      sheetStyle={[styles.sheet, { paddingBottom: Math.max(insets.bottom, Spacing.three) }]}
      brandedBackground={false}>
      <View style={styles.sheetHandle} />

      <View style={styles.sheetHeader}>
        <View style={styles.sheetHeaderText}>
          <Text style={styles.sheetTitle}>
            {existingDocument ? 'Replace ID Proof' : 'Upload ID Proof'}
          </Text>
          <Text style={styles.sheetSubtitle}>Select document type and choose a file</Text>
        </View>
        <Pressable
          onPress={() => {
            if (!saving) onClose();
          }}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel="Close"
          style={({ pressed }) => [styles.sheetCloseBtn, pressed && styles.pressed]}>
          <X size={18} color={Colors.light.text} strokeWidth={2.2} />
        </Pressable>
      </View>

      <ScrollView
        style={styles.sheetScroll}
        contentContainerStyle={styles.sheetScrollContent}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}>
        <Text style={styles.fieldLabel}>ID Proof Type</Text>
        <View style={styles.optionList}>
          {ID_PROOF_TYPE_OPTIONS.map((option) => {
            const active = selectedType === option.id;
            return (
              <Pressable
                key={option.id}
                onPress={() => {
                  setSelectedType(option.id);
                  setError(null);
                }}
                accessibilityRole="radio"
                accessibilityState={{ checked: active }}
                style={({ pressed }) => [
                  styles.optionRow,
                  active && styles.optionRowActive,
                  pressed && styles.pressed,
                ]}>
                <View style={styles.optionTextWrap}>
                  <Text style={[styles.optionTitle, active && styles.optionTitleActive]}>
                    {option.label}
                  </Text>
                  <Text style={styles.optionSubtitle}>{option.subtitle}</Text>
                </View>
                <View style={[styles.radioCircle, active && styles.radioCircleActive]}>
                  {active ? <Check size={13} color={Colors.light.surface} strokeWidth={2.8} /> : null}
                </View>
              </Pressable>
            );
          })}
        </View>

        {selectedType === 'other_id' ? (
          <View style={styles.fieldGroup}>
            <Text style={styles.fieldLabel}>Document Name *</Text>
            <TextInput
              value={customLabel}
              onChangeText={(value) => {
                setCustomLabel(value);
                setError(null);
              }}
              placeholder="e.g. Ration Card, Employee ID"
              placeholderTextColor={Colors.light.textDisabled}
              style={styles.input}
              maxLength={60}
            />
          </View>
        ) : null}

        <View style={styles.fieldGroup}>
          <Text style={styles.fieldLabel}>Document File (PDF, JPG, JPEG, PNG)</Text>
          {selectedFile ? (
            <SelectedFilePreview file={selectedFile} onClear={() => setSelectedFile(null)} />
          ) : (
            <FileSourceButtons
              disabled={saving}
              onSelectFile={(file) => {
                setSelectedFile(file);
                setError(null);
              }}
              onError={setError}
            />
          )}
        </View>

        {error ? (
          <View style={styles.errorBanner}>
            <Text style={styles.errorText}>{error}</Text>
          </View>
        ) : null}
      </ScrollView>

      <View style={styles.sheetFooter}>
        <Pressable
          onPress={() => {
            if (!saving) onClose();
          }}
          disabled={saving}
          accessibilityRole="button"
          style={({ pressed }) => [styles.cancelBtn, pressed && styles.pressed]}>
          <Text style={styles.cancelBtnText}>Cancel</Text>
        </Pressable>

        <Pressable
          onPress={() => void handleSubmit()}
          disabled={saving || !selectedFile}
          accessibilityRole="button"
          accessibilityLabel={existingDocument ? 'Replace ID Proof' : 'Upload ID Proof'}
          style={({ pressed }) => [
            styles.submitBtn,
            (saving || !selectedFile) && styles.submitBtnDisabled,
            pressed && !saving && selectedFile && styles.pressed,
          ]}>
          {saving ? (
            <ActivityIndicator size="small" color={Colors.light.surface} />
          ) : (
            <CheckCircle2 size={17} color={Colors.light.surface} strokeWidth={2.1} />
          )}
          <Text style={styles.submitBtnText}>
            {saving
              ? 'Uploading...'
              : existingDocument
                ? 'Replace Document'
                : 'Upload Document'}
          </Text>
        </Pressable>
      </View>
    </SheetOverlayModal>
  );
}

/* -------------------------------------------------------------------------- */
/*                       2. Rental Agreement Upload Sheet                     */
/* -------------------------------------------------------------------------- */

type RentalAgreementUploadSheetProps = {
  visible: boolean;
  existingDocument: TenantDocumentRecord | null;
  onClose: () => void;
  onSave: (payload: {
    file: SelectedDocumentFile;
    existingDocumentId?: string;
  }) => Promise<{ ok: true } | { ok: false; errorMessage: string }>;
};

export function RentalAgreementUploadSheet({
  visible,
  existingDocument,
  onClose,
  onSave,
}: RentalAgreementUploadSheetProps) {
  const insets = useSafeAreaInsets();
  const [selectedFile, setSelectedFile] = useState<SelectedDocumentFile | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (visible) {
      setSelectedFile(null);
      setError(null);
      setSaving(false);
    }
  }, [visible, existingDocument]);

  const handleSubmit = async () => {
    if (!selectedFile) {
      setError('Please select a PDF rental agreement to upload.');
      return;
    }

    setError(null);
    setSaving(true);
    try {
      const result = await onSave({
        file: selectedFile,
        existingDocumentId: existingDocument?.id,
      });
      if (!result.ok) {
        setError(result.errorMessage);
        return;
      }
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <SheetOverlayModal
      visible={visible}
      onRequestClose={() => {
        if (!saving) onClose();
      }}
      backdropAccessibilityLabel="Close rental agreement upload"
      sheetStyle={[styles.sheet, { paddingBottom: Math.max(insets.bottom, Spacing.three) }]}
      brandedBackground={false}>
      <View style={styles.sheetHandle} />

      <View style={styles.sheetHeader}>
        <View style={styles.sheetHeaderText}>
          <Text style={styles.sheetTitle}>
            {existingDocument ? 'Replace Agreement PDF' : 'Upload Agreement PDF'}
          </Text>
          <Text style={styles.sheetSubtitle}>Upload the signed rental agreement as a PDF</Text>
        </View>
        <Pressable
          onPress={() => {
            if (!saving) onClose();
          }}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel="Close"
          style={({ pressed }) => [styles.sheetCloseBtn, pressed && styles.pressed]}>
          <X size={18} color={Colors.light.text} strokeWidth={2.2} />
        </Pressable>
      </View>

      <View style={styles.compactSheetBody}>
        <Text style={styles.fieldLabel}>Agreement File (PDF only)</Text>
        {selectedFile ? (
          <SelectedFilePreview file={selectedFile} onClear={() => setSelectedFile(null)} />
        ) : (
          <FileSourceButtons
            pdfOnly
            disabled={saving}
            onSelectFile={(file) => {
              setSelectedFile(file);
              setError(null);
            }}
            onError={setError}
          />
        )}

        {error ? (
          <View style={styles.errorBanner}>
            <Text style={styles.errorText}>{error}</Text>
          </View>
        ) : null}
      </View>

      <View style={styles.sheetFooter}>
        <Pressable
          onPress={() => {
            if (!saving) onClose();
          }}
          disabled={saving}
          accessibilityRole="button"
          style={({ pressed }) => [styles.cancelBtn, pressed && styles.pressed]}>
          <Text style={styles.cancelBtnText}>Cancel</Text>
        </Pressable>

        <Pressable
          onPress={() => void handleSubmit()}
          disabled={saving || !selectedFile}
          accessibilityRole="button"
          accessibilityLabel={existingDocument ? 'Replace Agreement PDF' : 'Upload Agreement PDF'}
          style={({ pressed }) => [
            styles.submitBtn,
            (saving || !selectedFile) && styles.submitBtnDisabled,
            pressed && !saving && selectedFile && styles.pressed,
          ]}>
          {saving ? (
            <ActivityIndicator size="small" color={Colors.light.surface} />
          ) : (
            <CheckCircle2 size={17} color={Colors.light.surface} strokeWidth={2.1} />
          )}
          <Text style={styles.submitBtnText}>
            {saving
              ? 'Uploading...'
              : existingDocument
                ? 'Replace PDF'
                : 'Upload PDF'}
          </Text>
        </Pressable>
      </View>
    </SheetOverlayModal>
  );
}

/* -------------------------------------------------------------------------- */
/*                        3. Other Document Upload Sheet                      */
/* -------------------------------------------------------------------------- */

type OtherDocumentUploadSheetProps = {
  visible: boolean;
  existingDocument: TenantDocumentRecord | null;
  onClose: () => void;
  onSave: (payload: {
    displayName: string;
    otherCategory: TenantOtherDocumentCategory;
    file: SelectedDocumentFile;
    existingDocumentId?: string;
  }) => Promise<{ ok: true } | { ok: false; errorMessage: string }>;
};

export function OtherDocumentUploadSheet({
  visible,
  existingDocument,
  onClose,
  onSave,
}: OtherDocumentUploadSheetProps) {
  const insets = useSafeAreaInsets();
  const [docName, setDocName] = useState('');
  const [category, setCategory] = useState<TenantOtherDocumentCategory>('company_college_id');
  const [selectedFile, setSelectedFile] = useState<SelectedDocumentFile | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (visible) {
      setDocName(existingDocument?.displayName ?? '');
      setCategory(existingDocument?.otherCategory ?? 'company_college_id');
      setSelectedFile(null);
      setError(null);
      setSaving(false);
    }
  }, [visible, existingDocument]);

  const handleSubmit = async () => {
    if (!selectedFile) {
      setError('Please select a PDF, JPG, JPEG, or PNG file to upload.');
      return;
    }

    const fallbackName =
      selectedFile.fileName.replace(/\.[^/.]+$/, '').trim() || 'Additional Document';
    const finalName = docName.trim() || fallbackName;

    setError(null);
    setSaving(true);
    try {
      const result = await onSave({
        displayName: finalName,
        otherCategory: category,
        file: selectedFile,
        existingDocumentId: existingDocument?.id,
      });
      if (!result.ok) {
        setError(result.errorMessage);
        return;
      }
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <SheetOverlayModal
      visible={visible}
      onRequestClose={() => {
        if (!saving) onClose();
      }}
      backdropAccessibilityLabel="Close other document upload"
      sheetStyle={[styles.sheet, { paddingBottom: Math.max(insets.bottom, Spacing.three) }]}
      brandedBackground={false}>
      <View style={styles.sheetHandle} />

      <View style={styles.sheetHeader}>
        <View style={styles.sheetHeaderText}>
          <Text style={styles.sheetTitle}>
            {existingDocument ? 'Replace Document' : 'Add Document'}
          </Text>
          <Text style={styles.sheetSubtitle}>Upload any additional PDF or image file</Text>
        </View>
        <Pressable
          onPress={() => {
            if (!saving) onClose();
          }}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel="Close"
          style={({ pressed }) => [styles.sheetCloseBtn, pressed && styles.pressed]}>
          <X size={18} color={Colors.light.text} strokeWidth={2.2} />
        </Pressable>
      </View>

      <ScrollView
        style={styles.sheetScroll}
        contentContainerStyle={styles.sheetScrollContent}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}>
        <View style={styles.fieldGroup}>
          <Text style={styles.fieldLabel}>Document Name</Text>
          <TextInput
            value={docName}
            onChangeText={(value) => {
              setDocName(value);
              setError(null);
            }}
            placeholder="e.g. Company ID Card, Electricity Bill"
            placeholderTextColor={Colors.light.textDisabled}
            style={styles.input}
            maxLength={80}
          />
        </View>

        <View style={styles.fieldGroup}>
          <Text style={styles.fieldLabel}>Category</Text>
          <View style={styles.categoryWrap}>
            {OTHER_DOCUMENT_CATEGORY_OPTIONS.map((item) => {
              const active = category === item.id;
              return (
                <Pressable
                  key={item.id}
                  onPress={() => setCategory(item.id)}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: active }}
                  style={({ pressed }) => [
                    styles.categoryChip,
                    active && styles.categoryChipActive,
                    pressed && styles.pressed,
                  ]}>
                  <Text
                    style={[
                      styles.categoryChipText,
                      active && styles.categoryChipTextActive,
                    ]}>
                    {item.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        <View style={styles.fieldGroup}>
          <Text style={styles.fieldLabel}>Document File (PDF, JPG, JPEG, PNG)</Text>
          {selectedFile ? (
            <SelectedFilePreview file={selectedFile} onClear={() => setSelectedFile(null)} />
          ) : (
            <FileSourceButtons
              disabled={saving}
              onSelectFile={(file) => {
                setSelectedFile(file);
                if (!docName.trim()) {
                  setDocName(file.fileName.replace(/\.[^/.]+$/, '').trim());
                }
                setError(null);
              }}
              onError={setError}
            />
          )}
        </View>

        {error ? (
          <View style={styles.errorBanner}>
            <Text style={styles.errorText}>{error}</Text>
          </View>
        ) : null}
      </ScrollView>

      <View style={styles.sheetFooter}>
        <Pressable
          onPress={() => {
            if (!saving) onClose();
          }}
          disabled={saving}
          accessibilityRole="button"
          style={({ pressed }) => [styles.cancelBtn, pressed && styles.pressed]}>
          <Text style={styles.cancelBtnText}>Cancel</Text>
        </Pressable>

        <Pressable
          onPress={() => void handleSubmit()}
          disabled={saving || !selectedFile}
          accessibilityRole="button"
          accessibilityLabel={existingDocument ? 'Replace Document' : 'Upload Document'}
          style={({ pressed }) => [
            styles.submitBtn,
            (saving || !selectedFile) && styles.submitBtnDisabled,
            pressed && !saving && selectedFile && styles.pressed,
          ]}>
          {saving ? (
            <ActivityIndicator size="small" color={Colors.light.surface} />
          ) : (
            <CheckCircle2 size={17} color={Colors.light.surface} strokeWidth={2.1} />
          )}
          <Text style={styles.submitBtnText}>
            {saving
              ? 'Uploading...'
              : existingDocument
                ? 'Replace Document'
                : 'Upload Document'}
          </Text>
        </Pressable>
      </View>
    </SheetOverlayModal>
  );
}

const styles = StyleSheet.create({
  sheet: {
    backgroundColor: Colors.light.surface,
    borderTopLeftRadius: Radius.sheet,
    borderTopRightRadius: Radius.sheet,
    maxHeight: '88%',
    paddingTop: 10,
  },
  sheetHandle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: Colors.light.borderStrong,
    alignSelf: 'center',
    marginBottom: 8,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingHorizontal: Spacing.three,
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: Colors.light.border,
  },
  sheetHeaderText: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  sheetTitle: {
    fontSize: 17,
    lineHeight: 22,
    fontWeight: '600',
    color: Colors.light.text,
  },
  sheetSubtitle: {
    fontSize: 12.5,
    lineHeight: 17,
    color: Colors.light.textSecondary,
  },
  sheetCloseBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: Colors.light.backgroundElement,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetScroll: {
    flexGrow: 0,
  },
  sheetScrollContent: {
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.three,
    paddingBottom: Spacing.three,
    gap: Spacing.three,
  },
  compactSheetBody: {
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.three,
    gap: 10,
  },
  fieldGroup: {
    gap: 8,
  },
  fieldLabel: {
    fontSize: 13.5,
    lineHeight: 18,
    fontWeight: '600',
    color: Colors.light.text,
  },
  optionList: {
    gap: 8,
  },
  optionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.light.border,
    backgroundColor: Colors.light.surface,
  },
  optionRowActive: {
    borderColor: Colors.light.primary,
    backgroundColor: Colors.light.primaryMuted,
  },
  optionTextWrap: {
    flex: 1,
    minWidth: 0,
    gap: 1,
  },
  optionTitle: {
    fontSize: 14,
    lineHeight: 19,
    fontWeight: '600',
    color: Colors.light.text,
  },
  optionTitleActive: {
    color: Colors.light.primary,
  },
  optionSubtitle: {
    fontSize: 12,
    lineHeight: 16,
    color: Colors.light.textSecondary,
  },
  radioCircle: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 1.6,
    borderColor: Colors.light.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.light.surface,
  },
  radioCircleActive: {
    borderColor: Colors.light.primary,
    backgroundColor: Colors.light.primary,
  },
  input: {
    minHeight: 46,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.light.borderStrong,
    backgroundColor: Colors.light.surface,
    paddingHorizontal: 14,
    fontSize: 14.5,
    color: Colors.light.text,
  },
  categoryWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  categoryChip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.light.borderStrong,
    backgroundColor: Colors.light.surface,
  },
  categoryChipActive: {
    borderColor: Colors.light.primary,
    backgroundColor: Colors.light.primaryMuted,
  },
  categoryChipText: {
    fontSize: 12.5,
    lineHeight: 16,
    fontWeight: '500',
    color: Colors.light.textSecondary,
  },
  categoryChipTextActive: {
    color: Colors.light.primary,
    fontWeight: '600',
  },
  pickerGroup: {
    gap: 10,
  },
  chooseFileBtn: {
    minHeight: 50,
    borderRadius: Radius.md,
    borderWidth: 1.2,
    borderStyle: 'dashed',
    borderColor: Colors.light.primary,
    backgroundColor: Colors.light.primaryMuted,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 9,
    paddingHorizontal: 16,
  },
  chooseFileBtnText: {
    fontSize: 14,
    fontWeight: '600',
    color: Colors.light.primary,
  },
  nativeSourceRow: {
    flexDirection: 'row',
    gap: 10,
  },
  sourceBtn: {
    flex: 1,
    minHeight: 42,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.light.borderStrong,
    backgroundColor: Colors.light.surface,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
  },
  sourceBtnText: {
    fontSize: 13.5,
    fontWeight: '500',
    color: Colors.light.textSecondary,
  },
  selectedFileCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 12,
    paddingVertical: 12,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.light.primaryBorder,
    backgroundColor: Colors.light.primaryMuted,
  },
  selectedFileIcon: {
    width: 40,
    height: 40,
    borderRadius: 10,
    backgroundColor: Colors.light.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  selectedFileText: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  selectedFileName: {
    fontSize: 13.5,
    lineHeight: 18,
    fontWeight: '600',
    color: Colors.light.text,
  },
  selectedFileMeta: {
    fontSize: 12,
    lineHeight: 16,
    color: Colors.light.primary,
  },
  clearFileBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: Colors.light.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  errorBanner: {
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.light.expenseBorder,
    backgroundColor: Colors.light.expenseMuted,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  errorText: {
    fontSize: 13,
    lineHeight: 18,
    color: Colors.light.expenseText,
  },
  sheetFooter: {
    flexDirection: 'row',
    gap: 10,
    paddingHorizontal: Spacing.three,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: Colors.light.border,
  },
  cancelBtn: {
    minWidth: 96,
    minHeight: 46,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.light.borderStrong,
    backgroundColor: Colors.light.surface,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
  cancelBtnText: {
    fontSize: 14.5,
    fontWeight: '600',
    color: Colors.light.textSecondary,
  },
  submitBtn: {
    flex: 1,
    minHeight: 46,
    borderRadius: Radius.md,
    backgroundColor: Colors.light.primary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    paddingHorizontal: 16,
  },
  submitBtnDisabled: {
    backgroundColor: Colors.light.borderStrong,
  },
  submitBtnText: {
    fontSize: 14.5,
    fontWeight: '600',
    color: Colors.light.surface,
  },
  btnDisabled: {
    opacity: 0.55,
  },
  pressed: {
    opacity: 0.72,
  },
});
