/**
 * Image storage (receipt photos, Lounge photos).
 * REAL: Vercel Blob when BLOB_READ_WRITE_TOKEN is set. MOCK: in-memory.
 */
import { randomUUID } from "node:crypto";
import { envSet, keyMockMode } from "./mode";

export interface StoredFile {
  url: string;
  key: string;
  mock: boolean;
}

export interface StorageAdapter {
  put(key: string, data: Blob | ArrayBuffer, contentType: string): Promise<StoredFile>;
}

const memoryStore = new Map<string, { bytes: number; contentType: string }>();

export const mockStorage: StorageAdapter = {
  async put(key, data, contentType) {
    const bytes = data instanceof Blob ? data.size : data.byteLength;
    memoryStore.set(key, { bytes, contentType });
    return { url: `mock://${key}`, key, mock: true };
  },
};

/** Stored images are private: the app serves them at this path, to signed-in people only (src/app/(key)/key/img). */
export const KEY_IMAGE_PREFIX = "/key/img/";
/** What is saved in place of an image URL when the upload failed, so the row still saves and the Back Room can say so. */
export const UPLOAD_FAILED = "failed://upload";

/**
 * Vercel Blob, PRIVATE access (the store is private; a public put is refused, which crashed the
 * apply form on Dec 11-12 2026). The saved "url" is our own path, never a public link.
 */
export const vercelBlobStorage: StorageAdapter = {
  async put(key, data, contentType) {
    const { put } = await import("@vercel/blob");
    const res = await put(key, data instanceof Blob ? data : new Blob([data], { type: contentType }), {
      access: "private",
      contentType,
      addRandomSuffix: true,
    });
    return { url: `${KEY_IMAGE_PREFIX}${res.pathname}`, key: res.pathname, mock: false };
  },
};

/**
 * Store an image without ever throwing: a storage problem must not stop an application, a receipt
 * or a Lounge post from saving. Returns the URL to save, or null when it could not be stored.
 */
export async function safePut(key: string, data: Blob | ArrayBuffer, contentType: string, adapter: StorageAdapter = storage()): Promise<string | null> {
  try {
    return (await adapter.put(key, data, contentType)).url;
  } catch (e) {
    console.error(`[key.storage] upload failed for ${key.split("/")[0]}: ${e instanceof Error ? e.message : e}`);
    return null;
  }
}

/** Who may open a stored image, from its path: Lounge photos = any member; proofs and receipts = the team only. */
export function imageAccess(pathname: string): "member" | "team" | null {
  if (!/^(key-apply|key-receipts|key-lounge)\/[a-z0-9]+\/[A-Za-z0-9._-]+$/.test(pathname) || pathname.includes("..")) return null;
  return pathname.startsWith("key-lounge/") ? "member" : "team";
}

export function storage(): StorageAdapter {
  if (keyMockMode() || !envSet("BLOB_READ_WRITE_TOKEN")) return mockStorage;
  return vercelBlobStorage;
}

const IMAGE_EXT = /^(jpe?g|png|webp|heic|heif|gif)$/i;

function safeKey(folder: string, word: string, ext: string): string {
  const safeExt = IMAGE_EXT.test(ext) ? ext.toLowerCase() : "jpg";
  const safeWord = word.toLowerCase().replace(/[^a-z0-9]/g, "") || "x";
  return `${folder}/${safeWord}/${randomUUID()}.${safeExt}`;
}

export function receiptStorageKey(word: string, ext: string): string {
  return safeKey("key-receipts", word, ext);
}

/** Apply-page proof screenshots (past sale, last-30-days stats). */
export function applyStorageKey(handle: string, ext: string): string {
  return safeKey("key-apply", handle, ext);
}

export function loungeStorageKey(word: string, ext: string): string {
  return safeKey("key-lounge", word, ext);
}

/** Only real stored images are rendered (our private path, or an older public https URL); mock:// and failed uploads show a note. */
export function isRenderableImage(url: string | null | undefined): url is string {
  return typeof url === "string" && (/^https:\/\//.test(url) || (url.startsWith(KEY_IMAGE_PREFIX) && imageAccess(url.slice(KEY_IMAGE_PREFIX.length)) !== null));
}
