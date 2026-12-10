/**
 * THE KEY — small pure helpers for onboarding, My Card and Home (no database,
 * no network; unit tested in tests/key-onboarding.test.ts).
 *
 *   Ship draft   what someone typed into the scent + address form, kept for a
 *                few minutes in a cookie when the server sends the form back
 *                (a missing scent or ZIP), so the typed fields come back filled
 *                in instead of empty. Tied to the member it was typed for.
 *   Trial code   the small "Your $39 code" card on Home for a trial member,
 *                shown only while their one-time code is unused and unexpired.
 */
import { KEY_CONFIG } from "./config";

/* ------------------------------------------------------------- ship draft */

export const SHIP_DRAFT_COOKIE = "lbh_key_ship_draft";
/** Ten minutes: long enough to fix the one field and send again, short enough not to linger on a shared phone. */
export const SHIP_DRAFT_MAX_AGE = 600;

const SHIP_FIELDS = ["name", "address1", "address2", "city", "province", "zip", "country"] as const;
export type ShipDraftFields = Partial<Record<(typeof SHIP_FIELDS)[number], string | null>>;
export interface ShipDraft {
  memberId: string;
  scent: string | null;
  ship: ShipDraftFields;
}

const clip = (v: unknown, max = 200): string | null => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);

/** The cookie value: base64url JSON of the typed fields only (each cut to 200 characters). */
export function encodeShipDraft(d: ShipDraft): string {
  const ship: ShipDraftFields = {};
  for (const k of SHIP_FIELDS) {
    const v = clip(d.ship[k]);
    if (v) ship[k] = v;
  }
  return Buffer.from(JSON.stringify({ m: d.memberId, s: clip(d.scent, 80), f: ship }), "utf8").toString("base64url");
}

/** Read the cookie back for this member. Anything else (another member's draft, junk, nothing) → null. */
export function decodeShipDraft(raw: string | null | undefined, memberId: string): ShipDraft | null {
  if (!raw) return null;
  try {
    const j = JSON.parse(Buffer.from(raw, "base64url").toString("utf8")) as { m?: unknown; s?: unknown; f?: Record<string, unknown> };
    if (!j || j.m !== memberId) return null;
    const ship: ShipDraftFields = {};
    for (const k of SHIP_FIELDS) {
      const v = clip(j.f?.[k]);
      if (v) ship[k] = v;
    }
    return { memberId, scent: clip(j.s, 80), ship };
  } catch {
    return null;
  }
}

/**
 * What the form shows: the typed draft wins field by field over what is on
 * file. With no draft the address on file is used as it is.
 */
export function shipForForm(onFile: Record<string, string | null | undefined> | null | undefined, draft: ShipDraft | null): Record<string, string | null> {
  const base: Record<string, string | null> = {};
  for (const [k, v] of Object.entries(onFile ?? {})) base[k] = v ?? null;
  if (!draft) return base;
  // A draft is a fresh attempt: the address fields it left empty are shown empty (not the old ones), the name falls back to the one on file.
  const out: Record<string, string | null> = { ...base };
  for (const k of SHIP_FIELDS) if (k !== "name" && k !== "country") out[k] = draft.ship[k] ?? null;
  out.name = draft.ship.name ?? base.name ?? null;
  out.country = draft.ship.country ?? base.country ?? "US";
  return out;
}

/** Errors that send the scent / address form back (the draft is only read for these). */
export const SHIP_DRAFT_ERRORS = ["scent", "address", "scentaddress"] as const;
export const isShipDraftError = (err: string | null | undefined): boolean => (SHIP_DRAFT_ERRORS as readonly string[]).includes(err ?? "");

/* ------------------------------------------------------------- trial code */

/**
 * Home's "Your $39 code" card for a trial member: their code while it is
 * unused and not expired, else null. `endsAt` is when the code stops (the
 * application's trialCodeEndsAt; without it, trialStartedAt + codeDays).
 */
export function trialCodeCard(
  m: { vip?: boolean | null; trialCode?: string | null; trialStartedAt?: Date | null; verified?: unknown },
  endsAt: Date | null,
  now: Date = new Date(),
): { code: string; endsAt: Date } | null {
  if (m.vip !== false || !m.trialCode) return null;
  if ((m.verified as Record<string, unknown> | null)?.trialCodeUsed) return null;
  const end = endsAt ?? (m.trialStartedAt ? new Date(m.trialStartedAt.getTime() + KEY_CONFIG.trial.codeDays * 86_400_000) : null);
  if (!end || end.getTime() <= now.getTime()) return null;
  return { code: m.trialCode, endsAt: end };
}
