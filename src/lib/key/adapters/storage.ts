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

export const vercelBlobStorage: StorageAdapter = {
  async put(key, data, contentType) {
    const { put } = await import("@vercel/blob");
    const res = await put(key, data instanceof Blob ? data : new Blob([data], { type: contentType }), {
      access: "public",
      contentType,
      addRandomSuffix: true,
    });
    return { url: res.url, key: res.pathname, mock: false };
  },
};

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

/** Only real, public image URLs are rendered; mock:// keys show a placeholder. */
export function isRenderableImage(url: string | null | undefined): url is string {
  return typeof url === "string" && /^https:\/\//.test(url);
}
