import * as ImagePicker from 'expo-image-picker';
import { Platform } from 'react-native';

import { readOwnerJsonFile, writeOwnerJsonFile } from '@/lib/profile-settings-storage';
import {
  TENANT_DOCUMENTS_DIR,
  TENANT_DOCUMENTS_STORAGE_VERSION,
  createEmptyTenantDocumentsSnapshot,
  generateTenantDocumentId,
  getTenantDocumentsFileName,
  isManagedTenantDocumentPath,
  removeTenantDocumentById,
  sanitizeFileSegment,
  sanitizeTenantDocumentsSnapshot,
  upsertTenantDocument,
  validateTenantDocumentFile,
} from '@/lib/tenant-documents';
import { normalizeOwnerScopeId } from '@/lib/workspace-isolation';
import type {
  PersistedTenantDocumentsSnapshot,
  TenantDocumentCategory,
  TenantDocumentRecord,
  TenantIdProofType,
  TenantOtherDocumentCategory,
} from '@/types/tenants';

const MAX_WEB_DATA_URL_BYTES = 3.5 * 1024 * 1024; // Keep localStorage safe

type ExpoFsModule = typeof import('expo-file-system');

type ExpoDocumentPickerAsset = {
  uri: string;
  name?: string;
  size?: number;
  mimeType?: string;
};

type ExpoDocumentPickerResult = {
  canceled: boolean;
  assets?: ExpoDocumentPickerAsset[] | null;
};

type ExpoDocumentPickerModule = {
  getDocumentAsync: (options?: {
    type?: string | string[];
    copyToCacheDirectory?: boolean;
    multiple?: boolean;
  }) => Promise<ExpoDocumentPickerResult>;
};

let cachedFs: ExpoFsModule | null | undefined;
function getFileSystem(): ExpoFsModule | null {
  if (Platform.OS === 'web') return null;
  if (cachedFs !== undefined) return cachedFs;
  try {
    // Dynamic require avoids breaking web or Node unit-test environments.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    cachedFs = require('expo-file-system') as ExpoFsModule;
    return cachedFs;
  } catch {
    cachedFs = null;
    return null;
  }
}

let cachedDocPicker: ExpoDocumentPickerModule | null | undefined;
function getDocumentPicker(): ExpoDocumentPickerModule | null {
  if (Platform.OS === 'web') return null;
  if (cachedDocPicker !== undefined) return cachedDocPicker;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    cachedDocPicker = require('expo-document-picker') as ExpoDocumentPickerModule;
    return cachedDocPicker;
  } catch {
    cachedDocPicker = null;
    return null;
  }
}

export type SelectedDocumentFile = {
  uri: string;
  fileName: string;
  mimeType: string;
  fileType: 'pdf' | 'image';
  extension: 'pdf' | 'jpg' | 'png';
  sizeBytes: number | null;
};

export type PickTenantDocumentResult =
  | { ok: true; file: SelectedDocumentFile }
  | { ok: false; cancelled?: boolean; errorMessage?: string };

export type SaveTenantDocumentResult =
  | { ok: true; document: TenantDocumentRecord; allDocuments: TenantDocumentRecord[] }
  | { ok: false; errorMessage: string };

export type RemoveTenantDocumentResult =
  | { ok: true; removedDocument: TenantDocumentRecord; allDocuments: TenantDocumentRecord[] }
  | { ok: false; errorMessage: string };

export function resolveDocumentScopeId(
  ownerId: string | null | undefined,
  isDemoMode: boolean
): string {
  if (isDemoMode) return 'demo';
  return normalizeOwnerScopeId(ownerId) ?? 'demo';
}

export function loadTenantDocumentsSnapshot(scopeId: string): PersistedTenantDocumentsSnapshot {
  const safeScope = normalizeOwnerScopeId(scopeId) ?? 'demo';
  const parsed = readOwnerJsonFile(getTenantDocumentsFileName(safeScope));
  return (
    sanitizeTenantDocumentsSnapshot(parsed, safeScope) ??
    createEmptyTenantDocumentsSnapshot(safeScope)
  );
}

export function loadAllDocumentsForScope(scopeId: string): TenantDocumentRecord[] {
  return loadTenantDocumentsSnapshot(scopeId).documents;
}

function saveTenantDocumentsSnapshot(
  scopeId: string,
  documents: TenantDocumentRecord[]
): boolean {
  const safeScope = normalizeOwnerScopeId(scopeId) ?? 'demo';
  const snapshot: PersistedTenantDocumentsSnapshot = {
    version: TENANT_DOCUMENTS_STORAGE_VERSION,
    ownerId: safeScope,
    updatedAt: new Date().toISOString(),
    documents,
  };
  return writeOwnerJsonFile(getTenantDocumentsFileName(safeScope), snapshot);
}

export function resolveTenantDocumentUri(storedRef: string | null | undefined): string | undefined {
  if (!storedRef) return undefined;
  const trimmed = storedRef.trim();
  if (!trimmed) return undefined;

  if (
    trimmed.startsWith('http://') ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('data:') ||
    trimmed.startsWith('blob:') ||
    trimmed.startsWith('file://') ||
    trimmed.startsWith('content://')
  ) {
    return trimmed;
  }

  if (isManagedTenantDocumentPath(trimmed)) {
    const fs = getFileSystem();
    if (!fs) return undefined;
    try {
      const parts = trimmed.split('/').filter(Boolean);
      const file = new fs.File(fs.Paths.document, ...parts);
      if (!file.exists) return undefined;
      return file.uri;
    } catch {
      return undefined;
    }
  }

  return trimmed;
}

export function deleteManagedTenantDocumentFile(storedRef: string | null | undefined): void {
  if (!isManagedTenantDocumentPath(storedRef) || !storedRef) return;
  const fs = getFileSystem();
  if (!fs) return;
  try {
    const parts = storedRef.trim().split('/').filter(Boolean);
    const file = new fs.File(fs.Paths.document, ...parts);
    if (file.exists) {
      file.delete();
    }
  } catch {
    // Non-fatal cleanup; previous file may already be gone.
  }
}

function readWebFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Could not read the selected file.'));
      }
    };
    reader.onerror = () => reject(new Error('Failed to read the selected file.'));
    reader.readAsDataURL(file);
  });
}

function pickWebFileViaInput(pdfOnly: boolean): Promise<PickTenantDocumentResult> {
  return new Promise((resolve) => {
    if (typeof document === 'undefined') {
      resolve({
        ok: false,
        errorMessage: 'File picker is not available in this environment.',
      });
      return;
    }

    const input = document.createElement('input');
    input.type = 'file';
    input.accept = pdfOnly ? '.pdf,application/pdf' : '.pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png';
    input.style.display = 'none';
    document.body.appendChild(input);

    let settled = false;
    const cleanup = () => {
      if (input.parentNode) {
        input.parentNode.removeChild(input);
      }
    };

    input.onchange = async () => {
      if (settled) return;
      settled = true;
      const picked = input.files?.[0];
      cleanup();

      if (!picked) {
        resolve({ ok: false, cancelled: true });
        return;
      }

      const validation = validateTenantDocumentFile({
        fileName: picked.name,
        uri: picked.name,
        mimeType: picked.type,
        sizeBytes: picked.size,
        pdfOnly,
      });

      if (!validation.ok) {
        resolve({ ok: false, errorMessage: validation.errorMessage });
        return;
      }

      if (picked.size > MAX_WEB_DATA_URL_BYTES) {
        resolve({
          ok: false,
          errorMessage: 'Browser storage supports files up to 3.5 MB. Please choose a smaller file.',
        });
        return;
      }

      try {
        const dataUrl = await readWebFileAsDataUrl(picked);
        resolve({
          ok: true,
          file: {
            uri: dataUrl,
            fileName: validation.cleanFileName,
            mimeType: validation.mimeType,
            fileType: validation.fileType,
            extension: validation.extension,
            sizeBytes: picked.size,
          },
        });
      } catch {
        resolve({
          ok: false,
          errorMessage: 'Could not read the selected file. Please try again.',
        });
      }
    };

    input.oncancel = () => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve({ ok: false, cancelled: true });
    };

    input.click();
  });
}

export async function pickTenantDocumentFromDevice(options: {
  pdfOnly?: boolean;
}): Promise<PickTenantDocumentResult> {
  const pdfOnly = Boolean(options.pdfOnly);

  if (Platform.OS === 'web') {
    return pickWebFileViaInput(pdfOnly);
  }

  const docPicker = getDocumentPicker();
  if (!docPicker) {
    return {
      ok: false,
      errorMessage: pdfOnly
        ? 'PDF selection requires expo-document-picker in this app build. Please rebuild with expo-document-picker installed.'
        : 'File browser requires expo-document-picker for PDFs. You can still upload JPG/PNG images using Photo Library or Camera.',
    };
  }

  try {
    const result = await docPicker.getDocumentAsync({
      type: pdfOnly
        ? ['application/pdf']
        : ['application/pdf', 'image/jpeg', 'image/png'],
      copyToCacheDirectory: true,
      multiple: false,
    });

    if (result.canceled || !result.assets || result.assets.length === 0) {
      return { ok: false, cancelled: true };
    }

    const asset = result.assets[0];
    const validation = validateTenantDocumentFile({
      fileName: asset.name,
      uri: asset.uri,
      mimeType: asset.mimeType,
      sizeBytes: typeof asset.size === 'number' ? asset.size : null,
      pdfOnly,
    });

    if (!validation.ok) {
      return { ok: false, errorMessage: validation.errorMessage };
    }

    return {
      ok: true,
      file: {
        uri: asset.uri,
        fileName: validation.cleanFileName,
        mimeType: validation.mimeType,
        fileType: validation.fileType,
        extension: validation.extension,
        sizeBytes: typeof asset.size === 'number' && Number.isFinite(asset.size) ? asset.size : null,
      },
    };
  } catch {
    return {
      ok: false,
      errorMessage: 'Could not open the file picker on this device. Please try again.',
    };
  }
}

export async function pickTenantDocumentImageFromLibrary(): Promise<PickTenantDocumentResult> {
  try {
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      return {
        ok: false,
        errorMessage: 'Photo library permission is required to select a document image.',
      };
    }

    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: false,
      quality: 0.85,
    });

    if (result.canceled || !result.assets || result.assets.length === 0) {
      return { ok: false, cancelled: true };
    }

    const asset = result.assets[0];
    const validation = validateTenantDocumentFile({
      fileName: asset.fileName,
      uri: asset.uri,
      mimeType: asset.mimeType,
      sizeBytes: typeof asset.fileSize === 'number' ? asset.fileSize : null,
      pdfOnly: false,
    });

    if (!validation.ok) {
      return { ok: false, errorMessage: validation.errorMessage };
    }

    return {
      ok: true,
      file: {
        uri: asset.uri,
        fileName: validation.cleanFileName,
        mimeType: validation.mimeType,
        fileType: validation.fileType,
        extension: validation.extension,
        sizeBytes:
          typeof asset.fileSize === 'number' && Number.isFinite(asset.fileSize)
            ? asset.fileSize
            : null,
      },
    };
  } catch {
    return {
      ok: false,
      errorMessage: 'Could not open your photo library. Please try again.',
    };
  }
}

export async function captureTenantDocumentFromCamera(): Promise<PickTenantDocumentResult> {
  try {
    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) {
      return {
        ok: false,
        errorMessage: 'Camera permission is required to take a document photo.',
      };
    }

    const result = await ImagePicker.launchCameraAsync({
      mediaTypes: ['images'],
      allowsEditing: false,
      quality: 0.85,
    });

    if (result.canceled || !result.assets || result.assets.length === 0) {
      return { ok: false, cancelled: true };
    }

    const asset = result.assets[0];
    const validation = validateTenantDocumentFile({
      fileName: asset.fileName,
      uri: asset.uri,
      mimeType: asset.mimeType,
      sizeBytes: typeof asset.fileSize === 'number' ? asset.fileSize : null,
      pdfOnly: false,
    });

    if (!validation.ok) {
      return { ok: false, errorMessage: validation.errorMessage };
    }

    return {
      ok: true,
      file: {
        uri: asset.uri,
        fileName: validation.cleanFileName,
        mimeType: validation.mimeType,
        fileType: validation.fileType,
        extension: validation.extension,
        sizeBytes:
          typeof asset.fileSize === 'number' && Number.isFinite(asset.fileSize)
            ? asset.fileSize
            : null,
      },
    };
  } catch {
    return {
      ok: false,
      errorMessage: 'Could not open the camera on this device. Try selecting from gallery instead.',
    };
  }
}

async function copyFileToManagedStorage(params: {
  scopeId: string;
  tenantId: string;
  docId: string;
  file: SelectedDocumentFile;
}): Promise<{ ok: true; storedUri: string } | { ok: false; errorMessage: string }> {
  const { scopeId, tenantId, docId, file } = params;

  if (
    Platform.OS === 'web' ||
    file.uri.startsWith('data:') ||
    file.uri.startsWith('http://') ||
    file.uri.startsWith('https://')
  ) {
    return { ok: true, storedUri: file.uri };
  }

  const fs = getFileSystem();
  if (!fs) {
    return { ok: true, storedUri: file.uri };
  }

  try {
    const safeScope = sanitizeFileSegment(scopeId, 'demo');
    const safeTenant = sanitizeFileSegment(tenantId, 'tenant');
    const targetDir = new fs.Directory(fs.Paths.document, TENANT_DOCUMENTS_DIR, safeScope, safeTenant);
    if (!targetDir.exists) {
      targetDir.create({ intermediates: true, idempotent: true });
    }
    const storedName = `${docId}.${file.extension}`;
    const destination = new fs.File(targetDir, storedName);
    const source = new fs.File(file.uri);
    await source.copy(destination, { overwrite: true });
    return {
      ok: true,
      storedUri: `${TENANT_DOCUMENTS_DIR}/${safeScope}/${safeTenant}/${storedName}`,
    };
  } catch {
    return {
      ok: false,
      errorMessage: 'Failed to save the document to device storage. Please try again.',
    };
  }
}

export async function saveOrReplaceTenantDocument(params: {
  scopeId: string;
  ownerId?: string;
  tenantId: string;
  category: TenantDocumentCategory;
  existingDocumentId?: string;
  idProofType?: TenantIdProofType;
  otherCategory?: TenantOtherDocumentCategory;
  displayName: string;
  file: SelectedDocumentFile;
}): Promise<SaveTenantDocumentResult> {
  const safeScope = normalizeOwnerScopeId(params.scopeId) ?? 'demo';
  const docId = params.existingDocumentId?.trim() || generateTenantDocumentId(params.category);

  const copyResult = await copyFileToManagedStorage({
    scopeId: safeScope,
    tenantId: params.tenantId,
    docId,
    file: params.file,
  });

  if (!copyResult.ok) {
    return { ok: false, errorMessage: copyResult.errorMessage };
  }

  const currentSnapshot = loadTenantDocumentsSnapshot(safeScope);
  const existingSameDoc = currentSnapshot.documents.find((d) => d.id === docId);
  const nowIso = new Date().toISOString();

  const record: TenantDocumentRecord = {
    id: docId,
    ...(params.ownerId ? { ownerId: params.ownerId } : { ownerId: safeScope }),
    tenantId: params.tenantId,
    category: params.category,
    ...(params.idProofType ? { idProofType: params.idProofType } : {}),
    ...(params.otherCategory ? { otherCategory: params.otherCategory } : {}),
    displayName: params.displayName.trim() || params.file.fileName,
    fileName: params.file.fileName,
    uri: copyResult.storedUri,
    mimeType: params.file.mimeType,
    fileType: params.file.fileType,
    sizeBytes: params.file.sizeBytes,
    uploadedAt: existingSameDoc?.uploadedAt ?? nowIso,
    updatedAt: nowIso,
  };

  const { nextDocuments, replacedDocuments } = upsertTenantDocument(
    currentSnapshot.documents,
    record
  );

  const persisted = saveTenantDocumentsSnapshot(safeScope, nextDocuments);
  if (!persisted) {
    if (copyResult.storedUri !== existingSameDoc?.uri) {
      deleteManagedTenantDocumentFile(copyResult.storedUri);
    }
    return {
      ok: false,
      errorMessage:
        Platform.OS === 'web'
          ? 'Browser storage is full. Please remove an older document or use a smaller file.'
          : 'Could not save document metadata. Please try again.',
    };
  }

  for (const oldDoc of replacedDocuments) {
    if (oldDoc.uri !== record.uri) {
      deleteManagedTenantDocumentFile(oldDoc.uri);
    }
  }

  return {
    ok: true,
    document: record,
    allDocuments: nextDocuments,
  };
}

export function deleteTenantDocument(params: {
  scopeId: string;
  tenantId: string;
  documentId: string;
}): RemoveTenantDocumentResult {
  const safeScope = normalizeOwnerScopeId(params.scopeId) ?? 'demo';
  const currentSnapshot = loadTenantDocumentsSnapshot(safeScope);
  const { nextDocuments, removedDocument } = removeTenantDocumentById(
    currentSnapshot.documents,
    params.tenantId,
    params.documentId
  );

  if (!removedDocument) {
    return {
      ok: false,
      errorMessage: 'Document could not be found.',
    };
  }

  const persisted = saveTenantDocumentsSnapshot(safeScope, nextDocuments);
  if (!persisted) {
    return {
      ok: false,
      errorMessage: 'Could not update saved documents. Please try again.',
    };
  }

  deleteManagedTenantDocumentFile(removedDocument.uri);

  return {
    ok: true,
    removedDocument,
    allDocuments: nextDocuments,
  };
}
