import * as ImagePicker from 'expo-image-picker';
import { Platform } from 'react-native';

import { normalizeOwnerScopeId } from '@/lib/workspace-isolation';
import type { SupportAttachment } from '@/types/profile-support';

export const SUPPORT_ATTACHMENTS_DIR = 'support-attachments';
export const MAX_SUPPORT_ATTACHMENTS = 4;
export const MAX_ATTACHMENT_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB

const ALLOWED_IMAGE_EXTENSIONS = new Set(['jpg', 'jpeg', 'png', 'webp', 'heic']);

export type PickAttachmentResult =
  | { ok: true; attachment: SupportAttachment }
  | { ok: false; cancelled?: boolean; errorMessage?: string };

type ExpoFsModule = typeof import('expo-file-system');

let cachedFs: ExpoFsModule | null | undefined;
function getFileSystem(): ExpoFsModule | null {
  if (Platform.OS === 'web') return null;
  if (cachedFs !== undefined) return cachedFs;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    cachedFs = require('expo-file-system') as ExpoFsModule;
    return cachedFs;
  } catch {
    cachedFs = null;
    return null;
  }
}

function getExtension(nameOrUri: string): string {
  const withoutQuery = nameOrUri.split('?')[0] ?? '';
  const match = /\.([a-zA-Z0-9]{2,5})$/.exec(withoutQuery);
  return (match?.[1] ?? 'jpg').toLowerCase();
}

function inferMimeType(ext: string, fallback?: string | null): string {
  if (fallback && fallback.startsWith('image/')) return fallback;
  switch (ext) {
    case 'png':
      return 'image/png';
    case 'webp':
      return 'image/webp';
    case 'heic':
      return 'image/heic';
    default:
      return 'image/jpeg';
  }
}

export function isManagedSupportAttachmentPath(value?: string | null): boolean {
  if (!value) return false;
  const trimmed = value.trim();
  return (
    trimmed.startsWith(`${SUPPORT_ATTACHMENTS_DIR}/`) &&
    !trimmed.includes('..') &&
    !trimmed.includes('\\')
  );
}

export function formatFileSize(bytes: number | null | undefined): string {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes <= 0) {
    return 'Image';
  }
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

async function persistAttachmentLocally(
  ownerId: string,
  asset: ImagePicker.ImagePickerAsset
): Promise<SupportAttachment> {
  const safeOwnerId = normalizeOwnerScopeId(ownerId) ?? 'owner';
  const extRaw = getExtension(asset.fileName ?? asset.uri);
  const ext = ALLOWED_IMAGE_EXTENSIONS.has(extRaw) ? (extRaw === 'jpeg' ? 'jpg' : extRaw) : 'jpg';
  const id = `att_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  const fileName = asset.fileName?.trim() || `proof-${id.slice(-5)}.${ext}`;
  const mimeType = inferMimeType(ext, asset.mimeType);
  const sizeBytes =
    typeof asset.fileSize === 'number' && Number.isFinite(asset.fileSize) ? asset.fileSize : null;

  let storedUri = asset.uri;

  const fs = getFileSystem();
  if (
    fs &&
    !asset.uri.startsWith('http://') &&
    !asset.uri.startsWith('https://') &&
    !asset.uri.startsWith('data:')
  ) {
    try {
      const ownerDir = new fs.Directory(fs.Paths.document, SUPPORT_ATTACHMENTS_DIR, safeOwnerId);
      if (!ownerDir.exists) {
        ownerDir.create({ intermediates: true, idempotent: true });
      }
      const relativeName = `${id}.${ext}`;
      const destination = new fs.File(ownerDir, relativeName);
      const source = new fs.File(asset.uri);
      await source.copy(destination, { overwrite: true });
      storedUri = `${SUPPORT_ATTACHMENTS_DIR}/${safeOwnerId}/${relativeName}`;
    } catch {
      // Fall back to picked URI if copy fails on a platform edge case.
      storedUri = asset.uri;
    }
  }

  return {
    id,
    name: fileName,
    uri: storedUri,
    mimeType,
    sizeBytes,
    width: typeof asset.width === 'number' && asset.width > 0 ? asset.width : null,
    height: typeof asset.height === 'number' && asset.height > 0 ? asset.height : null,
    addedAt: new Date().toISOString(),
  };
}

export function resolveSupportAttachmentUri(storedRef: string | null | undefined): string | undefined {
  if (!storedRef) return undefined;
  const trimmed = storedRef.trim();
  if (!trimmed) return undefined;

  if (
    trimmed.startsWith('http://') ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('data:') ||
    trimmed.startsWith('file://') ||
    trimmed.startsWith('content://') ||
    trimmed.startsWith('blob:')
  ) {
    return trimmed;
  }

  if (isManagedSupportAttachmentPath(trimmed)) {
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

export function deleteSupportAttachmentFile(storedRef: string | null | undefined): void {
  if (!isManagedSupportAttachmentPath(storedRef) || !storedRef) return;
  const fs = getFileSystem();
  if (!fs) return;
  try {
    const parts = storedRef.trim().split('/').filter(Boolean);
    const file = new fs.File(fs.Paths.document, ...parts);
    if (file.exists) {
      file.delete();
    }
  } catch {
    // Non-fatal cleanup.
  }
}

async function processPickedAsset(
  ownerId: string,
  result: ImagePicker.ImagePickerResult
): Promise<PickAttachmentResult> {
  if (result.canceled || !result.assets || result.assets.length === 0) {
    return { ok: false, cancelled: true };
  }

  const asset = result.assets[0];
  if (!asset.uri) {
    return { ok: false, errorMessage: 'Selected image could not be read. Please try another file.' };
  }

  if (typeof asset.fileSize === 'number' && asset.fileSize > MAX_ATTACHMENT_SIZE_BYTES) {
    return {
      ok: false,
      errorMessage: 'Image is larger than 10 MB. Please choose a smaller screenshot or photo.',
    };
  }

  const ext = getExtension(asset.fileName ?? asset.uri);
  if (asset.mimeType && !asset.mimeType.startsWith('image/') && !ALLOWED_IMAGE_EXTENSIONS.has(ext)) {
    return {
      ok: false,
      errorMessage: 'Only image screenshots or photos (JPG, PNG, WEBP, HEIC) are supported right now.',
    };
  }

  const attachment = await persistAttachmentLocally(ownerId, asset);
  return { ok: true, attachment };
}

export async function pickSupportAttachmentFromLibrary(
  ownerId: string
): Promise<PickAttachmentResult> {
  try {
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      return {
        ok: false,
        errorMessage: 'Photo library permission is required to attach a screenshot or photo.',
      };
    }

    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: false,
      quality: 0.8,
    });

    return await processPickedAsset(ownerId, result);
  } catch {
    return {
      ok: false,
      errorMessage: 'Could not open your photo library. Please try again.',
    };
  }
}

export async function captureSupportAttachmentFromCamera(
  ownerId: string
): Promise<PickAttachmentResult> {
  try {
    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) {
      return {
        ok: false,
        errorMessage: 'Camera permission is required to take a proof photo.',
      };
    }

    const result = await ImagePicker.launchCameraAsync({
      mediaTypes: ['images'],
      allowsEditing: false,
      quality: 0.8,
    });

    return await processPickedAsset(ownerId, result);
  } catch {
    return {
      ok: false,
      errorMessage: 'Could not open the camera on this device. Try selecting from gallery instead.',
    };
  }
}
