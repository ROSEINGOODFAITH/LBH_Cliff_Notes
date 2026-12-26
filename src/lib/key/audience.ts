/**
 * Audience check (Dec 26 2026): a daily Claude run screens TikTok creators for "comment pods" (UGC creators
 * who all comment on each other's posts) and posts one rating per handle to /api/key/audience-checks.
 * The Waitlist shows it as a small badge next to the proof badge. Pure helpers only (no database), so the
 * route, the page and the tests share one set of rules.
 */
import { createHash, timingSafeEqual } from "node:crypto";
import { z } from "zod";

export const AUDIENCE_RATINGS = ["green", "yellow", "red", "unknown"] as const;
export type AudienceRating = (typeof AUDIENCE_RATINGS)[number];

/** A check older than this counts as "not checked" again on the unrated list. */
export const AUDIENCE_STALE_DAYS = 30;
/** Most checks in one POST. */
export const AUDIENCE_MAX_BATCH = 50;

/** One spelling per handle: trimmed, no leading @, lowercase. "" when nothing is left. */
export function normalizeHandle(raw: string | null | undefined): string {
  return (raw ?? "").trim().replace(/^@+/, "").trim().toLowerCase();
}

/** The badge on the Waitlist card. */
export function audienceBadge(rating: string): { icon: string; label: string } {
  switch (rating) {
    case "green":
      return { icon: "🟢", label: "Real" };
    case "yellow":
      return { icon: "🟡", label: "Mixed" };
    case "red":
      return { icon: "🔴", label: "Likely pod" };
    default:
      return { icon: "⚪", label: "Couldn't check" };
  }
}

const DETAIL_LABELS: Record<string, string> = {
  videosChecked: "Videos checked",
  commentersSampled: "Commenters sampled",
  ugcCommenterShare: "UGC commenters",
  repeatCommenters: "Repeat commenters",
  notes: "Notes",
};

/** The free-form details as short "Label: value" lines for the badge's drop-down (known keys first, plain words). */
export function audienceDetailLines(details: unknown): string[] {
  if (!details || typeof details !== "object" || Array.isArray(details)) return [];
  const entries = Object.entries(details as Record<string, unknown>).filter(([, v]) => v !== null && v !== undefined && v !== "");
  const known = Object.keys(DETAIL_LABELS);
  entries.sort(([a], [b]) => (known.includes(a) ? known.indexOf(a) : 99) - (known.includes(b) ? known.indexOf(b) : 99));
  return entries.slice(0, 12).map(([k, v]) => {
    const label = DETAIL_LABELS[k] ?? k.replace(/[_-]+/g, " ").replace(/([a-z])([A-Z])/g, "$1 $2").replace(/^./, (c) => c.toUpperCase());
    let value: string;
    if (k === "ugcCommenterShare" && typeof v === "number" && v >= 0 && v <= 1) value = `${Math.round(v * 100)}%`;
    else if (Array.isArray(v)) value = v.map((x) => (typeof x === "object" ? JSON.stringify(x) : String(x))).join(", ");
    else if (typeof v === "object") value = JSON.stringify(v);
    else value = String(v);
    return `${label}: ${value.length > 300 ? `${value.slice(0, 300)}…` : value}`;
  });
}

/** True when there is no check, or the last one is older than AUDIENCE_STALE_DAYS. */
export function needsAudienceCheck(checkedAt: Date | null | undefined, now: Date = new Date()): boolean {
  if (!checkedAt) return true;
  return now.getTime() - checkedAt.getTime() > AUDIENCE_STALE_DAYS * 86_400_000;
}

/**
 * Bearer-token check for the audience routes (no Clerk session: the scheduled run calls them).
 * 503 when KEY_AUDIENCE_TOKEN is not set (the feature is off), 401 for a missing or wrong token.
 * Both sides are hashed first so the comparison is constant time whatever their lengths.
 */
export function checkAudienceAuth(header: string | null | undefined, token: string | null | undefined = process.env.KEY_AUDIENCE_TOKEN): { ok: true } | { ok: false; status: 401 | 503; error: string } {
  const want = (token ?? "").trim();
  if (!want) return { ok: false, status: 503, error: "Audience checks are not set up (KEY_AUDIENCE_TOKEN is missing)" };
  const m = /^Bearer\s+(.+)$/i.exec((header ?? "").trim());
  const given = m ? m[1].trim() : "";
  const a = createHash("sha256").update(given).digest();
  const b = createHash("sha256").update(want).digest();
  if (!given || !timingSafeEqual(a, b)) return { ok: false, status: 401, error: "Unauthorized" };
  return { ok: true };
}

const handleField = z
  .string()
  .max(100)
  .transform(normalizeHandle)
  .refine((h) => /^[a-z0-9._]{1,64}$/.test(h), "handle must be letters, numbers, dots or underscores");

const checkSchema = z.object({
  handle: handleField,
  platform: z.string().trim().toLowerCase().regex(/^[a-z]{2,20}$/).default("tiktok"),
  rating: z.enum(AUDIENCE_RATINGS),
  reason: z.string().trim().min(1).max(200),
  details: z
    .record(z.unknown())
    .refine((d) => JSON.stringify(d).length <= 4000, "details is too large (4000 characters max)")
    .optional(),
  source: z.string().trim().toLowerCase().regex(/^[a-z_]{1,30}$/).optional(),
  /** When the check ran (ISO). Defaults to now; never in the future. */
  checkedAt: z.coerce.date().optional(),
});

export const audiencePostSchema = z.object({
  checks: z.array(checkSchema).min(1).max(AUDIENCE_MAX_BATCH),
});

export type AudienceCheckInput = z.output<typeof checkSchema>;

/** Same platform + handle twice in one batch: the last one wins (Postgres can't upsert one key twice in a statement). */
export function dedupeChecks(checks: AudienceCheckInput[]): AudienceCheckInput[] {
  const byKey = new Map<string, AudienceCheckInput>();
  for (const c of checks) byKey.set(`${c.platform}:${c.handle}`, c);
  return [...byKey.values()];
}
