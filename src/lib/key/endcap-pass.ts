/**
 * The endcap "fast pass" (Dec 28 2026): a personal link David emails to a creator he has
 * already gifted or talked to. Opening it and signing in with THAT email makes them an
 * approved member straight away (no waitlist, no onboarding) and lands them on the endcap
 * finder. Pure: signing and checking only. Server side: endcap-pass-service.ts.
 * Tested in tests/key-endcap.test.ts.
 *
 *   token = base64url(JSON {e: email, p: "endcap", x: expiry in unix seconds}) + "." + base64url(HMAC-SHA256)
 *
 * The key is derived from a secret the app already has (CLERK_SECRET_KEY), the same way as
 * the apply form's stamp (formSecret in spam.ts), with its own label, so a stamp can never
 * pass as a pass. Nothing is stored: a link works until it expires (the week's end plus
 * KEY_CONFIG.endcap.passGraceDays). It only ever lets in the person who can sign in to that
 * email, so a forwarded link is useless to anyone else.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { KEY_CONFIG } from "./config";

export const PASS_PURPOSE = "endcap" as const;
const DAY = 86_400_000;

export function passSecret(base: string | undefined | null = process.env.CLERK_SECRET_KEY): Buffer | null {
  if (!base) return null;
  return createHmac("sha256", base).update("the-key/endcap-pass/v1").digest();
}

export function normalizePassEmail(raw: string | null | undefined): string | null {
  const e = (raw ?? "").trim().toLowerCase();
  return e.length <= 254 && /^[^\s@<>(),;:"]+@[^\s@<>(),;:"]+\.[a-z]{2,}$/.test(e) ? e : null;
}

/** When a pass made now stops working: the week's end plus the grace days. */
export function passExpiry(endsAt: string = KEY_CONFIG.inStoreVideo.week.endsAt, graceDays: number = KEY_CONFIG.endcap.passGraceDays): Date {
  return new Date(Date.parse(endsAt) + graceDays * DAY);
}

const sign = (secret: Buffer, body: string) => createHmac("sha256", secret).update(body).digest("base64url");

export function signPass(v: { email: string; exp: Date }, secret: Buffer): string {
  const email = normalizePassEmail(v.email);
  if (!email) throw new Error("not an email");
  const body = Buffer.from(JSON.stringify({ e: email, p: PASS_PURPOSE, x: Math.floor(v.exp.getTime() / 1000) })).toString("base64url");
  return `${body}.${sign(secret, body)}`;
}

/** Shape only (cheap, before any crypto): base64url "." base64url, not absurdly long. */
export function isWellFormedPass(token: string | null | undefined): token is string {
  return typeof token === "string" && token.length < 600 && /^[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{43}$/.test(token);
}

export type PassCheck = { ok: true; email: string; exp: Date } | { ok: false; reason: "malformed" | "bad_signature" | "wrong_purpose" | "expired" | "no_secret" };

export function verifyPass(token: string | null | undefined, secret: Buffer | null, now: Date = new Date()): PassCheck {
  if (!secret) return { ok: false, reason: "no_secret" };
  if (!isWellFormedPass(token)) return { ok: false, reason: "malformed" };
  const [body, sig] = token.split(".");
  const want = Buffer.from(sign(secret, body));
  const got = Buffer.from(sig);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return { ok: false, reason: "bad_signature" };
  let data: { e?: unknown; p?: unknown; x?: unknown };
  try {
    data = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
  } catch {
    return { ok: false, reason: "malformed" };
  }
  if (data.p !== PASS_PURPOSE) return { ok: false, reason: "wrong_purpose" };
  const email = normalizePassEmail(typeof data.e === "string" ? data.e : null);
  if (!email || typeof data.x !== "number") return { ok: false, reason: "malformed" };
  const exp = new Date(data.x * 1000);
  if (now.getTime() >= exp.getTime()) return { ok: false, reason: "expired" };
  return { ok: true, email, exp };
}

/** The signed-in email is the pass's email (case and spaces ignored). */
export function passEmailMatches(passEmail: string, signedInEmail: string | null | undefined): boolean {
  const a = normalizePassEmail(passEmail);
  return Boolean(a && a === normalizePassEmail(signedInEmail));
}

/** "ja•••@gmail.com": enough to recognise, not enough to copy. */
export function maskEmail(email: string): string {
  const [user, domain] = email.split("@");
  if (!domain) return "•••";
  return `${user.slice(0, Math.min(2, Math.max(1, user.length - 1)))}•••@${domain}`;
}

/** /key/pass/<token> on this site. */
export function passLink(origin: string, token: string): string {
  return `${origin.replace(/\/+$/, "")}/key/pass/${token}`;
}

/** A pasted list (one per line; commas, semicolons and spaces also split) → unique emails, plus what wasn't one. */
export function parsePassEmails(text: string, max = 500): { emails: string[]; bad: string[] } {
  const seen = new Set<string>();
  const emails: string[] = [];
  const bad: string[] = [];
  for (const raw of text.split(/[\s,;]+/)) {
    const v = raw.replace(/^<|>$/g, "").trim();
    if (!v) continue;
    const e = normalizePassEmail(v);
    if (!e) {
      if (bad.length < 50) bad.push(v.slice(0, 80));
      continue;
    }
    if (seen.has(e) || emails.length >= max) continue;
    seen.add(e);
    emails.push(e);
  }
  return { emails, bad };
}

/** email,link rows as a CSV file (header first). */
export function passCsv(rows: Array<{ email: string; link: string }>): string {
  const cell = (raw: string) => {
    const v = /^[=+\-@]/.test(raw) ? `'${raw}` : raw; // never a formula in a spreadsheet
    return /[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
  };
  return ["email,link", ...rows.map((r) => `${cell(r.email)},${cell(r.link)}`)].join("\n") + "\n";
}

/** The pass token in a sign-in redirect ("/key/pass/<token>"), or null. */
export function passTokenFromPath(path: string | null | undefined): string | null {
  const m = /^\/key\/pass\/([^/?#]+)/.exec(path ?? "");
  return m && isWellFormedPass(m[1]) ? m[1] : null;
}
