/**
 * In-store video FILE uploads (endcap week, Dec 28 2026). Pure rules, no I/O, shared by
 * the phone (before it uploads), the token route (/key/upload/instore) and the submit
 * action. Tested in tests/key-endcap.test.ts.
 *
 * The file goes from the phone straight to the PRIVATE Vercel Blob store (client upload):
 * our route only hands out a short-lived token, and only to a signed-in member, only for a
 * path under key-instore/<their member id>/, only for video/* up to the size limit. The
 * submit action then checks the path it is given belongs to that member.
 */
import { KEY_CONFIG } from "./config";

export const INSTORE_VIDEO_FOLDER = "key-instore";
/** Where the team plays a stored video back (src/app/(key)/key/video). */
export const KEY_VIDEO_PREFIX = "/key/video/";
/** What the blob token allows. Wildcard: any video type. */
export const INSTORE_VIDEO_TYPES = ["video/*"] as const;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type VideoFileProblem = "not_video" | "too_big" | "empty";
export const VIDEO_FILE_PROBLEM: Record<VideoFileProblem, string> = {
  not_video: "That isn't a video. Pick an .mp4 or .mov file.",
  too_big: `That video is too big. Keep it under 1 GB, or paste your post link instead.`,
  empty: "That file is empty. Pick the video again.",
};

const ext = (name: string) => (/\.([a-z0-9]{1,5})$/i.exec(name)?.[1] ?? "").toLowerCase();

/** Can this file be uploaded? (checked on the phone; the blob token enforces type and size again) */
export function checkVideoFile(f: { name: string; type: string; size: number }, c = KEY_CONFIG.inStoreVideo.upload): { ok: true } | { ok: false; problem: VideoFileProblem } {
  const type = (f.type ?? "").toLowerCase();
  // Some phones send no type for .mov: then the extension decides.
  const isVideo = type ? type.startsWith("video/") : (c.extensions as readonly string[]).includes(ext(f.name));
  if (!isVideo) return { ok: false, problem: "not_video" };
  if (!(f.size > 0)) return { ok: false, problem: "empty" };
  if (f.size > c.maxBytes) return { ok: false, problem: "too_big" };
  return { ok: true };
}

/**
 * The content type to upload with. iPhones sometimes hand over a .MOV with no type at all;
 * then it comes from the extension, so the blob store (video/* only) and the submit check
 * (contentType starts with video/) both see a video.
 */
export function videoContentType(f: { name: string; type: string }): string {
  const type = (f.type ?? "").toLowerCase();
  if (type.startsWith("video/")) return type;
  const e = ext(f.name);
  return e === "mov" ? "video/quicktime" : e === "m4v" ? "video/x-m4v" : "video/mp4";
}

/** The upload path the phone asks for: key-instore/<member id>/<safe file name>. */
export function instoreVideoPath(memberId: string, fileName: string): string {
  const e = ext(fileName);
  const safeExt = (KEY_CONFIG.inStoreVideo.upload.extensions as readonly string[]).includes(e) ? e : "mp4";
  return `${INSTORE_VIDEO_FOLDER}/${memberId}/video.${safeExt}`;
}

/**
 * Is this a stored in-store video path that belongs to this member? (What the token route
 * and the submit action accept; the blob store adds a random suffix to the file name.)
 */
export function isMemberVideoPath(pathname: string | null | undefined, memberId: string): pathname is string {
  if (typeof pathname !== "string" || !UUID.test(memberId) || pathname.length > 300 || pathname.includes("..")) return false;
  const m = /^key-instore\/([0-9a-f-]{36})\/[A-Za-z0-9._-]+$/.exec(pathname);
  return Boolean(m && m[1].toLowerCase() === memberId.toLowerCase());
}

/** Any stored in-store video path (for the team-only playback route). */
export function isInstoreVideoPath(pathname: string): boolean {
  const m = /^key-instore\/([0-9a-f-]{36})\/[A-Za-z0-9._-]+$/.exec(pathname);
  return Boolean(m && UUID.test(m[1]) && !pathname.includes(".."));
}

/** The token rules for one upload, or a refusal. `memberId` is the signed-in member (null = not signed in). */
export function uploadTokenRules(pathname: string, memberId: string | null, c = KEY_CONFIG.inStoreVideo.upload): { ok: true; rules: { allowedContentTypes: string[]; maximumSizeInBytes: number; addRandomSuffix: true; tokenPayload: string } } | { ok: false; message: string } {
  if (!memberId) return { ok: false, message: "Sign in first." };
  if (!isMemberVideoPath(pathname, memberId)) return { ok: false, message: "That upload isn't allowed." };
  return { ok: true, rules: { allowedContentTypes: [...INSTORE_VIDEO_TYPES], maximumSizeInBytes: c.maxBytes, addRandomSuffix: true, tokenPayload: memberId } };
}
