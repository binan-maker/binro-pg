import { Platform } from 'react-native';

/**
 * Abstracted tenant profile image storage service.
 *
 * Current backend: device-local app document storage (`expo-file-system`)
 * storing relative paths under `tenant-avatars/<tenantId>-<id>.<ext>`.
 *
 * Future migration: swap the internals of `saveTenantAvatar`,
 * `resolveTenantAvatarUri`, and `deleteTenantAvatar` to Supabase Storage
 * without changing any tenant UI components or data model fields.
 */

export const TENANT_AVATAR_DIR_NAME = 'tenant-avatars';

function sanitizeFileSegment(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48);
  return cleaned || 'tenant';
}

function inferImageExtension(uri: string): string {
  const withoutQuery = uri.split('?')[0] ?? '';
  const match = /\.([a-zA-Z0-9]{2,5})$/.exec(withoutQuery);
  const ext = (match?.[1] ?? 'jpg').toLowerCase();
  if (ext === 'jpeg' || ext === 'jpg' || ext === 'png' || ext === 'webp' || ext === 'heic') {
    return ext === 'jpeg' ? 'jpg' : ext;
  }
  return 'jpg';
}

export function isManagedTenantAvatarPath(value?: string | null): boolean {
  if (!value) return false;
  const trimmed = value.trim();
  return (
    trimmed.startsWith(`${TENANT_AVATAR_DIR_NAME}/`) &&
    !trimmed.includes('..') &&
    !trimmed.includes('\\')
  );
}

export function buildTenantAvatarRelativePath(tenantId: string, sourceUri: string): string {
  const safeId = sanitizeFileSegment(tenantId);
  const ext = inferImageExtension(sourceUri);
  const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  return `${TENANT_AVATAR_DIR_NAME}/${safeId}-${suffix}.${ext}`;
}

type ExpoFsModule = typeof import('expo-file-system');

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

function ensureAvatarDirectory(fs: ExpoFsModule) {
  const dir = new fs.Directory(fs.Paths.document, TENANT_AVATAR_DIR_NAME);
  if (!dir.exists) {
    dir.create({ intermediates: true, idempotent: true });
  }
  return dir;
}

/**
 * Copies a picked image URI into persistent application document storage and
 * returns the relative path (`tenant-avatars/...`) to store on the tenant record.
 * Falls back to the original URI on web where app document storage is unavailable.
 */
export async function saveTenantAvatar(
  tenantId: string,
  sourceUri: string
): Promise<string> {
  const trimmed = sourceUri.trim();
  if (!trimmed) return '';

  // Already a managed relative path or remote URL — keep as-is.
  if (
    isManagedTenantAvatarPath(trimmed) ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('data:')
  ) {
    return trimmed;
  }

  const fs = getFileSystem();
  if (!fs) {
    return trimmed;
  }

  const avatarDir = ensureAvatarDirectory(fs);
  const relativePath = buildTenantAvatarRelativePath(tenantId, trimmed);
  const fileName = relativePath.slice(TENANT_AVATAR_DIR_NAME.length + 1);
  const destination = new fs.File(avatarDir, fileName);
  const source = new fs.File(trimmed);

  await source.copy(destination, { overwrite: true });
  return relativePath;
}

/**
 * Resolves a stored tenant avatar reference (managed relative path, remote URL,
 * or legacy file URI) into a renderable image URI for `expo-image`.
 * Returns `undefined` when missing or when a managed local file no longer exists.
 */
export function resolveTenantAvatarUri(avatarRef?: string | null): string | undefined {
  if (!avatarRef) return undefined;
  const trimmed = avatarRef.trim();
  if (!trimmed) return undefined;

  if (
    trimmed.startsWith('http://') ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('data:')
  ) {
    return trimmed;
  }

  if (isManagedTenantAvatarPath(trimmed)) {
    const fs = getFileSystem();
    if (!fs) return undefined;
    try {
      const fileName = trimmed.slice(TENANT_AVATAR_DIR_NAME.length + 1);
      const file = new fs.File(fs.Paths.document, TENANT_AVATAR_DIR_NAME, fileName);
      if (!file.exists) {
        return undefined;
      }
      return file.uri;
    } catch {
      return undefined;
    }
  }

  return trimmed;
}

/**
 * Safely deletes a previously stored managed tenant avatar file from app storage.
 * Ignores remote URLs, external URIs, and missing files.
 */
export function deleteTenantAvatar(avatarRef?: string | null): void {
  if (!isManagedTenantAvatarPath(avatarRef)) return;
  const fs = getFileSystem();
  if (!fs || !avatarRef) return;

  try {
    const trimmed = avatarRef.trim();
    const fileName = trimmed.slice(TENANT_AVATAR_DIR_NAME.length + 1);
    const file = new fs.File(fs.Paths.document, TENANT_AVATAR_DIR_NAME, fileName);
    if (file.exists) {
      file.delete();
    }
  } catch {
    // Non-fatal cleanup error; old file may already be gone.
  }
}
