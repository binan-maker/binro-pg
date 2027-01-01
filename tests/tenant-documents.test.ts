import {
  ID_PROOF_TYPE_OPTIONS,
  MAX_TENANT_DOCUMENT_SIZE_BYTES,
  OTHER_DOCUMENT_CATEGORY_OPTIONS,
  TENANT_DOCUMENTS_STORAGE_VERSION,
  formatDocumentExtensionLabel,
  formatDocumentFileSize,
  getIdProofLabel,
  groupDocumentsForTenant,
  isManagedTenantDocumentPath,
  removeTenantDocumentById,
  sanitizeTenantDocumentsSnapshot,
  upsertTenantDocument,
  validateTenantDocumentFile,
} from '../src/lib/tenant-documents';
import type { TenantDocumentRecord } from '../src/types/tenants';

function assert(condition: unknown, message: string): void {
  if (!condition) {
    throw new Error(`Assertion failed: ${message}`);
  }
}

function assertEqual<T>(actual: T, expected: T, message: string): void {
  if (actual !== expected) {
    throw new Error(`Assertion failed: ${message}. Expected ${String(expected)}, got ${String(actual)}`);
  }
}

// 1. Required ID Proof types
const idTypes = ID_PROOF_TYPE_OPTIONS.map((o) => o.id);
assertEqual(idTypes.length, 6, 'Should expose 6 ID proof types');
for (const expected of ['aadhaar', 'pan', 'voter_id', 'passport', 'driving_licence', 'other_id']) {
  assert(idTypes.includes(expected as (typeof idTypes)[number]), `Missing ID proof type: ${expected}`);
}
assertEqual(getIdProofLabel('aadhaar'), 'Aadhaar Card', 'Aadhaar label');
assertEqual(getIdProofLabel('other_id', 'Ration Card'), 'Ration Card', 'Custom Other ID Proof label');

// 2. Ensure no policy/police verification category leaked into Other Document categories
const otherLabels = OTHER_DOCUMENT_CATEGORY_OPTIONS.map((o) => o.label.toLowerCase());
assert(
  !otherLabels.some((label) => label.includes('police') || label.includes('policy') || label.includes('verif')),
  'Other document categories must not include police/policy verification'
);

// 3. File validation: allowed types
const pdfCheck = validateTenantDocumentFile({
  fileName: 'agreement.pdf',
  uri: 'file:///agreement.pdf',
  mimeType: 'application/pdf',
  sizeBytes: 2048,
});
assert(pdfCheck.ok && pdfCheck.fileType === 'pdf' && pdfCheck.extension === 'pdf', 'PDF should pass');

const jpgCheck = validateTenantDocumentFile({
  fileName: 'aadhaar_front.jpg',
  uri: 'file:///aadhaar_front.jpg',
  mimeType: 'image/jpeg',
  sizeBytes: 1024,
});
assert(jpgCheck.ok && jpgCheck.fileType === 'image' && jpgCheck.extension === 'jpg', 'JPG should pass');

const jpegCheck = validateTenantDocumentFile({
  fileName: 'pan.jpeg',
  uri: 'file:///pan.jpeg',
  mimeType: 'image/jpeg',
  sizeBytes: 1024,
});
assert(jpegCheck.ok && jpegCheck.fileType === 'image' && jpegCheck.extension === 'jpg', 'JPEG should pass');

const pngCheck = validateTenantDocumentFile({
  fileName: 'passport.png',
  uri: 'file:///passport.png',
  mimeType: 'image/png',
  sizeBytes: 4096,
});
assert(pngCheck.ok && pngCheck.fileType === 'image' && pngCheck.extension === 'png', 'PNG should pass');

// 4. File validation: PDF-only agreement rejects images
const agreementImageCheck = validateTenantDocumentFile({
  fileName: 'agreement.jpg',
  uri: 'file:///agreement.jpg',
  mimeType: 'image/jpeg',
  sizeBytes: 1024,
  pdfOnly: true,
});
assert(!agreementImageCheck.ok, 'Agreement PDF-only check must reject JPG');

// 5. File validation: unsupported file types rejected
for (const badFile of [
  { fileName: 'script.exe', mimeType: 'application/x-msdownload' },
  { fileName: 'notes.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' },
  { fileName: 'clip.mp4', mimeType: 'video/mp4' },
  { fileName: 'archive.zip', mimeType: 'application/zip' },
]) {
  const result = validateTenantDocumentFile({
    fileName: badFile.fileName,
    uri: `file:///${badFile.fileName}`,
    mimeType: badFile.mimeType,
    sizeBytes: 1024,
  });
  assert(!result.ok, `Unsupported file ${badFile.fileName} must be rejected`);
}

// 6. File validation: oversized rejected
const tooBig = validateTenantDocumentFile({
  fileName: 'huge.pdf',
  uri: 'file:///huge.pdf',
  mimeType: 'application/pdf',
  sizeBytes: MAX_TENANT_DOCUMENT_SIZE_BYTES + 1,
});
assert(!tooBig.ok, 'Files larger than 15 MB must be rejected');

// 7. Formatting & path safety
assertEqual(formatDocumentExtensionLabel('id.jpeg', 'image'), 'JPG', 'JPEG displays as JPG');
assertEqual(formatDocumentExtensionLabel('agreement.pdf', 'pdf'), 'PDF', 'PDF displays as PDF');
assertEqual(formatDocumentFileSize(512), '512 B', 'Bytes format');
assertEqual(formatDocumentFileSize(2048), '2 KB', 'KB format');
assertEqual(formatDocumentFileSize(2.5 * 1024 * 1024), '2.5 MB', 'MB format');
assert(isManagedTenantDocumentPath('tenant-documents/owner1/ten1/doc.pdf'), 'Valid managed path');
assert(!isManagedTenantDocumentPath('tenant-documents/../secret.pdf'), 'Reject path traversal');

// 8. Upsert & Replace: no duplicates for ID Proof / Rental Agreement, multi-tenant isolation
const makeDoc = (overrides: Partial<TenantDocumentRecord>): TenantDocumentRecord => ({
  id: 'tdoc_1',
  ownerId: 'owner_a',
  tenantId: 'ten_1',
  category: 'id_proof',
  idProofType: 'aadhaar',
  displayName: 'Aadhaar Card',
  fileName: 'aadhaar_v1.jpg',
  uri: 'tenant-documents/owner_a/ten_1/tdoc_1.jpg',
  mimeType: 'image/jpeg',
  fileType: 'image',
  sizeBytes: 12000,
  uploadedAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
  ...overrides,
});

const docTen1Id = makeDoc({ id: 'tdoc_id_1', tenantId: 'ten_1', category: 'id_proof' });
const docTen2Id = makeDoc({ id: 'tdoc_id_2', tenantId: 'ten_2', category: 'id_proof' });
const replacedTen1Id = makeDoc({
  id: 'tdoc_id_1_new',
  tenantId: 'ten_1',
  category: 'id_proof',
  idProofType: 'pan',
  displayName: 'PAN Card',
  fileName: 'pan.pdf',
  uri: 'tenant-documents/owner_a/ten_1/tdoc_id_1_new.pdf',
  mimeType: 'application/pdf',
  fileType: 'pdf',
  updatedAt: '2026-12-02T00:00:00.000Z',
});

const upsert1 = upsertTenantDocument([docTen1Id, docTen2Id], replacedTen1Id);
assertEqual(upsert1.nextDocuments.length, 2, 'Replacing ID Proof must not create duplicate');
assertEqual(upsert1.replacedDocuments.length, 1, 'Old ID Proof returned for file cleanup');
assertEqual(upsert1.replacedDocuments[0].id, 'tdoc_id_1', 'Correct tenant ID Proof replaced');
assert(
  upsert1.nextDocuments.some((d) => d.id === 'tdoc_id_2'),
  'Other tenant document must remain untouched'
);

const agr1 = makeDoc({
  id: 'tdoc_agr_1',
  tenantId: 'ten_1',
  category: 'rental_agreement',
  displayName: 'Agreement PDF',
  fileName: 'agr_v1.pdf',
  mimeType: 'application/pdf',
  fileType: 'pdf',
});
const agr2 = makeDoc({
  id: 'tdoc_agr_2',
  tenantId: 'ten_1',
  category: 'rental_agreement',
  displayName: 'Agreement PDF',
  fileName: 'agr_v2.pdf',
  mimeType: 'application/pdf',
  fileType: 'pdf',
});
const upsertAgr = upsertTenantDocument([...upsert1.nextDocuments, agr1], agr2);
assertEqual(
  upsertAgr.nextDocuments.filter((d) => d.tenantId === 'ten_1' && d.category === 'rental_agreement').length,
  1,
  'Replacing Rental Agreement must not create duplicate'
);

// Other documents allow multiple, replace only matching id
const other1 = makeDoc({
  id: 'tdoc_oth_1',
  tenantId: 'ten_1',
  category: 'other',
  otherCategory: 'company_college_id',
  displayName: 'Company ID',
  fileName: 'company_id.png',
});
const other2 = makeDoc({
  id: 'tdoc_oth_2',
  tenantId: 'ten_1',
  category: 'other',
  otherCategory: 'utility_bill',
  displayName: 'Electricity Bill',
  fileName: 'bill.pdf',
  mimeType: 'application/pdf',
  fileType: 'pdf',
});
const withOthers = upsertTenantDocument(
  upsertTenantDocument(upsertAgr.nextDocuments, other1).nextDocuments,
  other2
).nextDocuments;
const groupedTen1 = groupDocumentsForTenant(withOthers, 'ten_1');
assertEqual(groupedTen1.idProof?.id, 'tdoc_id_1_new', 'Grouped ID Proof matches latest');
assertEqual(groupedTen1.rentalAgreement?.id, 'tdoc_agr_2', 'Grouped Agreement matches latest');
assertEqual(groupedTen1.otherDocuments.length, 2, 'Multiple other documents supported');

// Removal strictly scoped to tenant
const wrongTenantRemoval = removeTenantDocumentById(withOthers, 'ten_2', 'tdoc_oth_1');
assertEqual(wrongTenantRemoval.removedDocument, null, 'Must not remove another tenant document');
const validRemoval = removeTenantDocumentById(withOthers, 'ten_1', 'tdoc_oth_1');
assertEqual(validRemoval.removedDocument?.id, 'tdoc_oth_1', 'Should remove matching tenant document');

// Snapshot sanitization rejects mismatched ownerId
const rejectedSnap = sanitizeTenantDocumentsSnapshot(
  {
    version: TENANT_DOCUMENTS_STORAGE_VERSION,
    ownerId: 'owner_b',
    updatedAt: '2026-12-01T00:00:00.000Z',
    documents: [docTen1Id],
  },
  'owner_a'
);
assertEqual(rejectedSnap, null, 'Must reject snapshot belonging to a different owner');

const validSnap = sanitizeTenantDocumentsSnapshot(
  {
    version: TENANT_DOCUMENTS_STORAGE_VERSION,
    ownerId: 'owner_a',
    updatedAt: '2026-12-01T00:00:00.000Z',
    documents: [docTen1Id],
  },
  'owner_a'
);
assert(validSnap !== null && validSnap.documents.length === 1, 'Valid owner snapshot accepted');

console.log('ALL tenant-documents tests passed!');
