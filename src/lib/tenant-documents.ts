import { normalizeOwnerScopeId } from '@/lib/workspace-isolation';
import type {
  PersistedTenantDocumentsSnapshot,
  TenantDocumentCategory,
  TenantDocumentFileType,
  TenantDocumentRecord,
  TenantIdProofType,
  TenantOtherDocumentCategory,
} from '@/types/tenants';

export const TENANT_DOCUMENTS_DIR = 'tenant-documents';
export const TENANT_DOCUMENTS_STORAGE_VERSION = 1;
export const MAX_TENANT_DOCUMENT_SIZE_BYTES = 15 * 1024 * 1024; // 15 MB

export const ALLOWED_DOCUMENT_EXTENSIONS = new Set(['pdf', 'jpg', 'jpeg', 'png']);
export const ALLOWED_IMAGE_EXTENSIONS = new Set(['jpg', 'jpeg', 'png']);
export const ALLOWED_PDF_EXTENSIONS = new Set(['pdf']);

export type IdProofTypeOption = {
  id: TenantIdProofType;
  label: string;
  subtitle: string;
};

export const ID_PROOF_TYPE_OPTIONS: readonly IdProofTypeOption[] = [
  { id: 'aadhaar', label: 'Aadhaar Card', subtitle: 'Government identity card' },
  { id: 'pan', label: 'PAN Card', subtitle: 'Permanent Account Number card' },
  { id: 'voter_id', label: 'Voter ID', subtitle: 'Election Commission ID card' },
  { id: 'passport', label: 'Passport', subtitle: 'Government issued passport' },
  { id: 'driving_licence', label: 'Driving Licence', subtitle: 'State transport licence' },
  { id: 'other_id', label: 'Other ID Proof', subtitle: 'Any other valid govt ID' },
] as const;

export type OtherDocumentCategoryOption = {
  id: TenantOtherDocumentCategory;
  label: string;
};

export const OTHER_DOCUMENT_CATEGORY_OPTIONS: readonly OtherDocumentCategoryOption[] = [
  { id: 'company_college_id', label: 'Company / College ID' },
  { id: 'address_proof', label: 'Address Proof' },
  { id: 'photo', label: 'Tenant Photo' },
  { id: 'utility_bill', label: 'Utility Bill' },
  { id: 'income_proof', label: 'Income Proof' },
  { id: 'other', label: 'Other Document' },
] as const;

const VALID_ID_PROOF_TYPES = new Set<TenantIdProofType>(
  ID_PROOF_TYPE_OPTIONS.map((item) => item.id)
);
const VALID_OTHER_CATEGORIES = new Set<TenantOtherDocumentCategory>(
  OTHER_DOCUMENT_CATEGORY_OPTIONS.map((item) => item.id)
);
const VALID_DOC_CATEGORIES = new Set<TenantDocumentCategory>([
  'id_proof',
  'rental_agreement',
  'other',
]);

export function getTenantDocumentsFileName(scopeId: string): string {
  const safeScope = normalizeOwnerScopeId(scopeId) ?? 'demo';
  return `binro-tenant-documents-${safeScope}-v${TENANT_DOCUMENTS_STORAGE_VERSION}.json`;
}

export function getIdProofLabel(
  idProofType: TenantIdProofType | undefined,
  customName?: string
): string {
  if (idProofType === 'other_id' && customName?.trim()) {
    return customName.trim();
  }
  const found = ID_PROOF_TYPE_OPTIONS.find((item) => item.id === idProofType);
  return found ? found.label : 'ID Proof';
}

export function getOtherCategoryLabel(category: TenantOtherDocumentCategory | undefined): string {
  const found = OTHER_DOCUMENT_CATEGORY_OPTIONS.find((item) => item.id === category);
  return found ? found.label : 'Other Document';
}

export function extractFileExtension(fileNameOrUri: string | null | undefined): string {
  if (!fileNameOrUri) return '';
  const withoutQuery = fileNameOrUri.split(/[?#]/)[0] ?? '';
  const lastSegment = withoutQuery.split('/').pop() ?? withoutQuery;
  const dotIndex = lastSegment.lastIndexOf('.');
  if (dotIndex < 0 || dotIndex === lastSegment.length - 1) {
    return '';
  }
  return lastSegment.slice(dotIndex + 1).toLowerCase();
}

export function inferDocumentFileType(
  fileNameOrUri: string | null | undefined,
  mimeType?: string | null
): TenantDocumentFileType | null {
  const normalizedMime = (mimeType ?? '').trim().toLowerCase();
  const ext = extractFileExtension(fileNameOrUri);

  if (normalizedMime === 'application/pdf' || ext === 'pdf') {
    return 'pdf';
  }
  if (
    normalizedMime === 'image/jpeg' ||
    normalizedMime === 'image/jpg' ||
    normalizedMime === 'image/png' ||
    ALLOWED_IMAGE_EXTENSIONS.has(ext)
  ) {
    return 'image';
  }
  return null;
}

export function normalizeDocumentMimeType(
  fileNameOrUri: string,
  mimeType?: string | null
): string | null {
  const normalizedMime = (mimeType ?? '').trim().toLowerCase();
  const ext = extractFileExtension(fileNameOrUri);

  if (normalizedMime === 'application/pdf' || ext === 'pdf') {
    return 'application/pdf';
  }
  if (normalizedMime === 'image/png' || ext === 'png') {
    return 'image/png';
  }
  if (
    normalizedMime === 'image/jpeg' ||
    normalizedMime === 'image/jpg' ||
    ext === 'jpg' ||
    ext === 'jpeg'
  ) {
    return 'image/jpeg';
  }
  return null;
}

export function formatDocumentExtensionLabel(
  fileName: string | null | undefined,
  fileType: TenantDocumentFileType
): string {
  const ext = extractFileExtension(fileName);
  if (ext === 'jpeg') return 'JPG';
  if (ext && ALLOWED_DOCUMENT_EXTENSIONS.has(ext)) {
    return ext.toUpperCase();
  }
  return fileType === 'pdf' ? 'PDF' : 'IMG';
}

export function formatDocumentFileSize(bytes: number | null | undefined): string {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes <= 0) {
    return '';
  }
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function sanitizeFileSegment(raw: string, fallback: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
  return cleaned || fallback;
}

export function isManagedTenantDocumentPath(value?: string | null): boolean {
  if (!value) return false;
  const trimmed = value.trim();
  return (
    trimmed.startsWith(`${TENANT_DOCUMENTS_DIR}/`) &&
    !trimmed.includes('..') &&
    !trimmed.includes('\\')
  );
}

export type DocumentFileValidationResult =
  | {
      ok: true;
      fileType: TenantDocumentFileType;
      mimeType: string;
      extension: 'pdf' | 'jpg' | 'png';
      cleanFileName: string;
    }
  | {
      ok: false;
      errorMessage: string;
    };

export function validateTenantDocumentFile(params: {
  fileName?: string | null;
  uri?: string | null;
  mimeType?: string | null;
  sizeBytes?: number | null;
  pdfOnly?: boolean;
}): DocumentFileValidationResult {
  const rawName = (params.fileName ?? '').trim();
  const rawUri = (params.uri ?? '').trim();

  if (!rawUri) {
    return {
      ok: false,
      errorMessage: 'The selected file could not be read. Please choose another file.',
    };
  }

  const fileType = inferDocumentFileType(rawName || rawUri, params.mimeType);
  if (!fileType) {
    return {
      ok: false,
      errorMessage: params.pdfOnly
        ? 'Unsupported file type. Please select a PDF file for the rental agreement.'
        : 'Unsupported file type. Please select a PDF, JPG, JPEG, or PNG file.',
    };
  }

  if (params.pdfOnly && fileType !== 'pdf') {
    return {
      ok: false,
      errorMessage: 'Only PDF files are allowed for the rental agreement.',
    };
  }

  const extCandidate = extractFileExtension(rawName || rawUri);
  if (
    extCandidate &&
    !ALLOWED_DOCUMENT_EXTENSIONS.has(extCandidate) &&
    !params.mimeType
  ) {
    return {
      ok: false,
      errorMessage: params.pdfOnly
        ? 'Unsupported file type. Please select a PDF file.'
        : 'Unsupported file type. Please select a PDF, JPG, JPEG, or PNG file.',
    };
  }

  if (
    typeof params.sizeBytes === 'number' &&
    Number.isFinite(params.sizeBytes) &&
    params.sizeBytes > MAX_TENANT_DOCUMENT_SIZE_BYTES
  ) {
    return {
      ok: false,
      errorMessage: 'File is larger than 15 MB. Please select a smaller file.',
    };
  }

  const mimeType =
    normalizeDocumentMimeType(rawName || rawUri, params.mimeType) ??
    (fileType === 'pdf' ? 'application/pdf' : 'image/jpeg');

  const extension: 'pdf' | 'jpg' | 'png' =
    mimeType === 'application/pdf' ? 'pdf' : mimeType === 'image/png' ? 'png' : 'jpg';

  const fallbackName = `document.${extension}`;
  const cleanFileName = rawName || rawUri.split(/[?#]/)[0]?.split('/').pop() || fallbackName;

  return {
    ok: true,
    fileType,
    mimeType,
    extension,
    cleanFileName,
  };
}

export function createEmptyTenantDocumentsSnapshot(
  scopeId: string
): PersistedTenantDocumentsSnapshot {
  return {
    version: TENANT_DOCUMENTS_STORAGE_VERSION,
    ownerId: normalizeOwnerScopeId(scopeId) ?? 'demo',
    updatedAt: new Date().toISOString(),
    documents: [],
  };
}

function isValidDocumentRecord(raw: unknown): raw is TenantDocumentRecord {
  if (!raw || typeof raw !== 'object') return false;
  const candidate = raw as Record<string, unknown>;
  if (
    typeof candidate.id !== 'string' ||
    !candidate.id.trim() ||
    typeof candidate.tenantId !== 'string' ||
    !candidate.tenantId.trim() ||
    typeof candidate.category !== 'string' ||
    !VALID_DOC_CATEGORIES.has(candidate.category as TenantDocumentCategory) ||
    typeof candidate.displayName !== 'string' ||
    !candidate.displayName.trim() ||
    typeof candidate.fileName !== 'string' ||
    !candidate.fileName.trim() ||
    typeof candidate.uri !== 'string' ||
    !candidate.uri.trim() ||
    typeof candidate.mimeType !== 'string' ||
    (candidate.fileType !== 'pdf' && candidate.fileType !== 'image') ||
    typeof candidate.uploadedAt !== 'string' ||
    typeof candidate.updatedAt !== 'string'
  ) {
    return false;
  }

  if (
    candidate.idProofType !== undefined &&
    !VALID_ID_PROOF_TYPES.has(candidate.idProofType as TenantIdProofType)
  ) {
    return false;
  }
  if (
    candidate.otherCategory !== undefined &&
    !VALID_OTHER_CATEGORIES.has(candidate.otherCategory as TenantOtherDocumentCategory)
  ) {
    return false;
  }

  return true;
}

export function sanitizeTenantDocumentsSnapshot(
  parsed: unknown,
  expectedScopeId: string
): PersistedTenantDocumentsSnapshot | null {
  const safeScope = normalizeOwnerScopeId(expectedScopeId);
  if (!safeScope || !parsed || typeof parsed !== 'object') {
    return null;
  }
  const candidate = parsed as Record<string, unknown>;
  if (
    candidate.version !== TENANT_DOCUMENTS_STORAGE_VERSION ||
    !Array.isArray(candidate.documents)
  ) {
    return null;
  }
  if (
    typeof candidate.ownerId === 'string' &&
    candidate.ownerId.trim().length > 0 &&
    candidate.ownerId.trim() !== safeScope
  ) {
    return null;
  }

  const validDocs: TenantDocumentRecord[] = [];
  for (const item of candidate.documents) {
    if (!isValidDocumentRecord(item)) continue;
    if (item.ownerId && item.ownerId.trim() !== safeScope) continue;
    validDocs.push(item);
  }

  return {
    version: TENANT_DOCUMENTS_STORAGE_VERSION,
    ownerId: safeScope,
    updatedAt:
      typeof candidate.updatedAt === 'string' ? candidate.updatedAt : new Date().toISOString(),
    documents: validDocs,
  };
}

/**
 * Inserts or replaces a tenant document without creating duplicates.
 * - For `id_proof`: keeps at most one record per tenant (replaces existing ID Proof).
 * - For `rental_agreement`: keeps at most one record per tenant (replaces existing agreement).
 * - For `other`: replaces the matching `id` if present, otherwise appends cleanly.
 */
export function upsertTenantDocument(
  existing: readonly TenantDocumentRecord[],
  incoming: TenantDocumentRecord
): { nextDocuments: TenantDocumentRecord[]; replacedDocuments: TenantDocumentRecord[] } {
  const replacedDocuments: TenantDocumentRecord[] = [];
  const remaining: TenantDocumentRecord[] = [];

  for (const doc of existing) {
    const sameTenant = doc.tenantId === incoming.tenantId;
    const isMatchById = doc.id === incoming.id;
    const isSingletonMatch =
      sameTenant &&
      ((incoming.category === 'id_proof' && doc.category === 'id_proof') ||
        (incoming.category === 'rental_agreement' && doc.category === 'rental_agreement'));

    if (isMatchById || isSingletonMatch) {
      replacedDocuments.push(doc);
    } else {
      remaining.push(doc);
    }
  }

  return {
    nextDocuments: [incoming, ...remaining],
    replacedDocuments,
  };
}

export function removeTenantDocumentById(
  existing: readonly TenantDocumentRecord[],
  tenantId: string,
  documentId: string
): { nextDocuments: TenantDocumentRecord[]; removedDocument: TenantDocumentRecord | null } {
  let removedDocument: TenantDocumentRecord | null = null;
  const nextDocuments: TenantDocumentRecord[] = [];

  for (const doc of existing) {
    if (doc.tenantId === tenantId && doc.id === documentId) {
      removedDocument = doc;
    } else {
      nextDocuments.push(doc);
    }
  }

  return { nextDocuments, removedDocument };
}

export type GroupedTenantDocuments = {
  idProof: TenantDocumentRecord | null;
  rentalAgreement: TenantDocumentRecord | null;
  otherDocuments: TenantDocumentRecord[];
};

export function groupDocumentsForTenant(
  allDocuments: readonly TenantDocumentRecord[],
  tenantId: string
): GroupedTenantDocuments {
  let idProof: TenantDocumentRecord | null = null;
  let rentalAgreement: TenantDocumentRecord | null = null;
  const otherDocuments: TenantDocumentRecord[] = [];

  for (const doc of allDocuments) {
    if (doc.tenantId !== tenantId) continue;
    if (doc.category === 'id_proof') {
      if (!idProof || doc.updatedAt > idProof.updatedAt) {
        idProof = doc;
      }
    } else if (doc.category === 'rental_agreement') {
      if (!rentalAgreement || doc.updatedAt > rentalAgreement.updatedAt) {
        rentalAgreement = doc;
      }
    } else {
      otherDocuments.push(doc);
    }
  }

  otherDocuments.sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : 0));

  return {
    idProof,
    rentalAgreement,
    otherDocuments,
  };
}

export function generateTenantDocumentId(prefix: TenantDocumentCategory): string {
  const shortPrefix =
    prefix === 'id_proof' ? 'id' : prefix === 'rental_agreement' ? 'agr' : 'doc';
  return `tdoc_${shortPrefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}
