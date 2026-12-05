import {
  AuthSessionStorageAdapter,
  SecureSessionStorageError,
  SecureStoreDriver,
} from './types';

/**
 * Conservative configured UTF-8 byte ceiling per chunk.
 * Chosen to leave comfortable headroom under common native SecureStore/Keychain
 * item size constraints, without assuming a single universal platform limit.
 */
export const DEFAULT_SECURE_STORE_CHUNK_BYTES = 1800;

/**
 * Maximum chunk count permitted for a single stored item manifest.
 * Prevents malformed or corrupted manifests from triggering unbounded storage loops.
 */
export const DEFAULT_MAX_SECURE_STORE_CHUNKS = 256;

const STORAGE_KEY_PREFIX = 'binro_ss_v1';
const MANIFEST_VERSION = 1;
const MAX_GENERATION_ID_LENGTH = 128;

interface ChunkManifest {
  v: 1;
  gen: string;
  count: number;
}

export interface ChunkedStorageOptions {
  maxChunkBytes?: number;
  maxChunks?: number;
  generateId?: () => string;
}

interface ExpoGlobalLike {
  uuidv4?: () => string;
}

let fallbackSequence = 0;

function bytesToHex(bytes: Uint8Array): string {
  let hex = '';
  for (let i = 0; i < bytes.length; i += 1) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}

/**
 * Generates collision-resistant generation identifiers using the strongest
 * CSPRNG available in the active Expo/RN/Web/Node runtime without extra dependencies.
 */
function defaultGenerationId(): string {
  const expoGlobal = (globalThis as { expo?: ExpoGlobalLike }).expo;
  if (expoGlobal && typeof expoGlobal.uuidv4 === 'function') {
    const candidate = expoGlobal.uuidv4().replace(/-/g, '');
    if (/^[A-Za-z0-9_-]{8,128}$/.test(candidate)) {
      return candidate;
    }
  }

  const cryptoObj = globalThis.crypto;
  if (cryptoObj && typeof cryptoObj.randomUUID === 'function') {
    return cryptoObj.randomUUID().replace(/-/g, '');
  }

  if (cryptoObj && typeof cryptoObj.getRandomValues === 'function') {
    const bytes = new Uint8Array(16);
    cryptoObj.getRandomValues(bytes);
    return bytesToHex(bytes);
  }

  fallbackSequence += 1;
  const randomSuffix = Math.random().toString(36).slice(2, 10) || '0';
  return `${Date.now().toString(36)}_${fallbackSequence.toString(36)}_${randomSuffix}`;
}

function encodeUtf8Bytes(input: string): Uint8Array {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(input);
  }
  return Uint8Array.from(Buffer.from(input, 'utf8'));
}

function encodeKeyHex(logicalKey: string): string {
  return bytesToHex(encodeUtf8Bytes(logicalKey));
}

function manifestKeyFor(keyHex: string): string {
  return `${STORAGE_KEY_PREFIX}_m_${keyHex}`;
}

function chunkKeyFor(keyHex: string, generation: string, index: number): string {
  return `${STORAGE_KEY_PREFIX}_c_${keyHex}_${generation}_${index}`;
}

function utf8CodePointByteLength(codePoint: number): number {
  if (codePoint <= 0x7f) return 1;
  if (codePoint <= 0x7ff) return 2;
  if (codePoint <= 0xffff) return 3;
  return 4;
}

/**
 * Splits a string into UTF-8 byte-bounded chunks without ever splitting
 * multi-byte UTF-8 sequences or UTF-16 surrogate pairs.
 */
export function splitUtf8Chunks(value: string, maxChunkBytes: number): string[] {
  if (!Number.isInteger(maxChunkBytes) || maxChunkBytes < 64) {
    throw new Error('maxChunkBytes must be an integer >= 64.');
  }

  if (value.length === 0) {
    return [];
  }

  const chunks: string[] = [];
  let chunkStart = 0;
  let currentBytes = 0;
  let index = 0;

  while (index < value.length) {
    const codePoint = value.codePointAt(index)!;
    const utf16Units = codePoint > 0xffff ? 2 : 1;
    const charBytes = utf8CodePointByteLength(codePoint);

    if (currentBytes + charBytes > maxChunkBytes && index > chunkStart) {
      chunks.push(value.slice(chunkStart, index));
      chunkStart = index;
      currentBytes = 0;
    }

    currentBytes += charBytes;
    index += utf16Units;
  }

  if (chunkStart < value.length) {
    chunks.push(value.slice(chunkStart));
  }

  return chunks;
}

function parseManifest(rawManifest: string, maxChunks: number): ChunkManifest | null {
  try {
    const parsed: unknown = JSON.parse(rawManifest);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return null;
    }

    const candidate = parsed as Partial<ChunkManifest>;
    if (
      candidate.v !== MANIFEST_VERSION ||
      typeof candidate.gen !== 'string' ||
      candidate.gen.length === 0 ||
      candidate.gen.length > MAX_GENERATION_ID_LENGTH ||
      !/^[A-Za-z0-9_-]+$/.test(candidate.gen) ||
      typeof candidate.count !== 'number' ||
      !Number.isInteger(candidate.count) ||
      candidate.count < 0 ||
      candidate.count > maxChunks
    ) {
      return null;
    }

    return {
      v: MANIFEST_VERSION,
      gen: candidate.gen,
      count: candidate.count,
    };
  } catch {
    return null;
  }
}

/**
 * Creates a generation-scoped chunked storage adapter over a native
 * SecureStoreDriver.
 *
 * Concurrency note: the per-key operation queue is local to this adapter
 * instance (within a single JS process). Application code should use one
 * shared storage adapter instance across all auth/client consumers so that
 * concurrent reads, writes, and removals serialize consistently.
 */
export function createChunkedSecureStorage(
  driver: SecureStoreDriver,
  options: ChunkedStorageOptions = {}
): AuthSessionStorageAdapter {
  const maxChunkBytes =
    options.maxChunkBytes ?? DEFAULT_SECURE_STORE_CHUNK_BYTES;
  const maxChunks = options.maxChunks ?? DEFAULT_MAX_SECURE_STORE_CHUNKS;
  if (!Number.isInteger(maxChunks) || maxChunks < 1) {
    throw new Error('maxChunks must be an integer >= 1.');
  }

  const generateId = options.generateId ?? defaultGenerationId;

  // Per-key serialization lock, scoped locally to this adapter instance.
  const keyQueues = new Map<string, Promise<unknown>>();

  function withKeyLock<T>(logicalKey: string, task: () => Promise<T>): Promise<T> {
    if (typeof logicalKey !== 'string' || logicalKey.length === 0) {
      return Promise.reject(
        new SecureSessionStorageError(
          'INVALID_KEY',
          'Storage key must be a non-empty string.'
        )
      );
    }

    const previous = keyQueues.get(logicalKey) ?? Promise.resolve();
    const next = previous.catch(() => undefined).then(task);
    const tail = next.then(
      () => undefined,
      () => undefined
    );

    keyQueues.set(logicalKey, tail);
    void tail.finally(() => {
      if (keyQueues.get(logicalKey) === tail) {
        keyQueues.delete(logicalKey);
      }
    });

    return next;
  }

  async function ensureDriverAvailable(): Promise<void> {
    let available = false;
    try {
      available = await driver.isAvailableAsync();
    } catch (error) {
      throw new SecureSessionStorageError(
        'STORAGE_UNAVAILABLE',
        'Secure session storage availability check failed.',
        error
      );
    }

    if (!available) {
      throw new SecureSessionStorageError(
        'STORAGE_UNAVAILABLE',
        'Secure session storage is unavailable on this device.'
      );
    }
  }

  async function safeDeleteChunksBestEffort(
    keyHex: string,
    generation: string,
    count: number
  ): Promise<void> {
    const boundedCount = Math.min(Math.max(0, count), maxChunks);
    for (let i = 0; i < boundedCount; i += 1) {
      try {
        await driver.deleteItemAsync(chunkKeyFor(keyHex, generation, i));
      } catch {
        // Best-effort stale/rollback chunk cleanup.
      }
    }
  }

  async function safeDeleteKeyBestEffort(rawKey: string): Promise<void> {
    try {
      await driver.deleteItemAsync(rawKey);
    } catch {
      // Best-effort cleanup of corrupt or incomplete metadata.
    }
  }

  return {
    isServer: false,
    async getItem(key: string): Promise<string | null> {
      return withKeyLock(key, async () => {
        await ensureDriverAvailable();

        const keyHex = encodeKeyHex(key);
        const mKey = manifestKeyFor(keyHex);

        let rawManifest: string | null;
        try {
          rawManifest = await driver.getItemAsync(mKey);
        } catch (error) {
          throw new SecureSessionStorageError(
            'STORAGE_READ_FAILED',
            'Failed to read session metadata from secure storage.',
            error
          );
        }

        if (rawManifest === null) {
          return null;
        }

        const manifest = parseManifest(rawManifest, maxChunks);
        if (!manifest) {
          await safeDeleteKeyBestEffort(mKey);
          return null;
        }

        if (manifest.count === 0) {
          return '';
        }

        const parts: string[] = [];
        for (let i = 0; i < manifest.count; i += 1) {
          let chunk: string | null;
          try {
            chunk = await driver.getItemAsync(
              chunkKeyFor(keyHex, manifest.gen, i)
            );
          } catch (error) {
            throw new SecureSessionStorageError(
              'STORAGE_READ_FAILED',
              'Failed to read session chunk from secure storage.',
              error
            );
          }

          if (chunk === null) {
            // Incomplete/corrupted chunk sequence: delete manifest first so partial
            // session data is never exposed, then clean up remaining chunks best-effort.
            await safeDeleteKeyBestEffort(mKey);
            await safeDeleteChunksBestEffort(
              keyHex,
              manifest.gen,
              manifest.count
            );
            return null;
          }

          parts.push(chunk);
        }

        return parts.join('');
      });
    },

    async setItem(key: string, value: string): Promise<void> {
      if (typeof value !== 'string') {
        throw new SecureSessionStorageError(
          'STORAGE_WRITE_FAILED',
          'Session storage values must be strings.'
        );
      }

      return withKeyLock(key, async () => {
        await ensureDriverAvailable();

        const keyHex = encodeKeyHex(key);
        const mKey = manifestKeyFor(keyHex);

        const chunks = splitUtf8Chunks(value, maxChunkBytes);
        if (chunks.length > maxChunks) {
          throw new SecureSessionStorageError(
            'STORAGE_WRITE_FAILED',
            `Session payload requires ${chunks.length} chunks, exceeding maximum of ${maxChunks}.`
          );
        }

        let previousManifest: ChunkManifest | null = null;
        try {
          const rawExisting = await driver.getItemAsync(mKey);
          if (rawExisting !== null) {
            previousManifest = parseManifest(rawExisting, maxChunks);
          }
        } catch (error) {
          throw new SecureSessionStorageError(
            'STORAGE_READ_FAILED',
            'Failed to inspect existing session metadata before write.',
            error
          );
        }

        const newGen = generateId();
        if (
          typeof newGen !== 'string' ||
          newGen.length === 0 ||
          newGen.length > MAX_GENERATION_ID_LENGTH ||
          !/^[A-Za-z0-9_-]+$/.test(newGen)
        ) {
          throw new SecureSessionStorageError(
            'STORAGE_WRITE_FAILED',
            'Generated invalid secure storage generation identifier.'
          );
        }

        let writtenChunks = 0;

        try {
          for (let i = 0; i < chunks.length; i += 1) {
            await driver.setItemAsync(
              chunkKeyFor(keyHex, newGen, i),
              chunks[i]
            );
            writtenChunks += 1;
          }
        } catch (error) {
          // Manifest has not been updated yet, so newGen chunks are strictly uncommitted.
          await safeDeleteChunksBestEffort(keyHex, newGen, writtenChunks);
          throw new SecureSessionStorageError(
            'STORAGE_WRITE_FAILED',
            'Failed to write session chunk to secure storage.',
            error
          );
        }

        const nextManifest: ChunkManifest = {
          v: MANIFEST_VERSION,
          gen: newGen,
          count: chunks.length,
        };

        try {
          await driver.setItemAsync(mKey, JSON.stringify(nextManifest));
        } catch (commitError) {
          // Ambiguous manifest commit: setItemAsync(mKey) reported an error even
          // though the underlying keystore may have persisted the new manifest.
          // Inspect the manifest before deciding whether newGen chunks can be deleted.
          let inspectedManifest: ChunkManifest | null | undefined;
          let inspectionFailed = false;

          try {
            const rawAfterCommit = await driver.getItemAsync(mKey);
            inspectedManifest =
              rawAfterCommit === null
                ? null
                : parseManifest(rawAfterCommit, maxChunks);
          } catch {
            inspectionFailed = true;
          }

          if (!inspectionFailed && inspectedManifest?.gen === newGen) {
            // New generation IS committed: preserve newGen chunks and only clean
            // up superseded prior chunks best-effort.
            if (previousManifest && previousManifest.gen !== newGen) {
              await safeDeleteChunksBestEffort(
                keyHex,
                previousManifest.gen,
                previousManifest.count
              );
            }
          } else if (!inspectionFailed) {
            // Manifest confirmed uncommitted / still pointing elsewhere:
            // safe to roll back uncommitted newGen chunks while keeping previousManifest.
            await safeDeleteChunksBestEffort(keyHex, newGen, chunks.length);
          }
          // If inspectionFailed === true, preserve BOTH newGen and previousManifest
          // chunks so whichever generation exists in the manifest is never left dangling.

          throw new SecureSessionStorageError(
            'STORAGE_WRITE_FAILED',
            'Failed to commit session manifest to secure storage.',
            commitError
          );
        }

        if (previousManifest && previousManifest.gen !== newGen) {
          await safeDeleteChunksBestEffort(
            keyHex,
            previousManifest.gen,
            previousManifest.count
          );
        }
      });
    },

    async removeItem(key: string): Promise<void> {
      return withKeyLock(key, async () => {
        await ensureDriverAvailable();

        const keyHex = encodeKeyHex(key);
        const mKey = manifestKeyFor(keyHex);

        let manifest: ChunkManifest | null = null;
        try {
          const rawManifest = await driver.getItemAsync(mKey);
          if (rawManifest !== null) {
            manifest = parseManifest(rawManifest, maxChunks);
          }
        } catch (error) {
          throw new SecureSessionStorageError(
            'STORAGE_READ_FAILED',
            'Failed to read session metadata prior to removal.',
            error
          );
        }

        try {
          await driver.deleteItemAsync(mKey);
        } catch (error) {
          throw new SecureSessionStorageError(
            'STORAGE_REMOVE_FAILED',
            'Failed to remove session metadata from secure storage.',
            error
          );
        }

        if (manifest) {
          for (let i = 0; i < manifest.count; i += 1) {
            try {
              await driver.deleteItemAsync(
                chunkKeyFor(keyHex, manifest.gen, i)
              );
            } catch (error) {
              throw new SecureSessionStorageError(
                'STORAGE_REMOVE_FAILED',
                'Failed to remove session chunk from secure storage.',
                error
              );
            }
          }
        }
      });
    },
  };
}
