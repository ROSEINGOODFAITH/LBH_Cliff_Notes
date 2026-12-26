/**
 * THE KEY — bot checks for the public apply form (Dec 10 2026). Pure and unit tested
 * (tests/key-spam.test.ts); the DB side is spam-service.ts.
 *
 * Bots were filling /key/apply overnight (gibberish handles, strangers' emails, dotted-Gmail tricks,
 * 0 proofs) and each one got a real $39 trial code and a trial email from the owner's Gmail.
 * Layered, cheap, server side, no third party needed:
 *  a. honeypot  — a hidden field (odd name so phone autofill never fills it) people never see. Any value = a bot: pretend success, store nothing.
 *  b. fill time — a signed timestamp in the form. Sent < 4 s after the page was made, missing, forged or
 *                 older than 24 h = suspicious.
 *  c. rate      — per IP (hashed, never stored raw) and per email: more than 3 applications an hour from one IP,
 *                 a 2nd trial from one IP within 24 h, or the same email 3+ times in an hour = suspicious.
 *  d. looks     — a random-letter handle or email name, or a Gmail address with 3+ dots in its name = suspicious.
 *  e. Turnstile — optional (Cloudflare), only when both keys are set. A failed check adds to another reason;
 *                 on its own it never holds (real phones failed it).
 * Suspicious = held for the Back Room ("Suspected spam"): no Shopify code, no trial email, no owner alert,
 * and the applicant sees the same "You're in line" screen as everyone (bots are never told).
 */
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

/** The hidden honeypot field. A plausible name, so form-filling bots fill it. */
export const HONEYPOT_FIELD = "kx_hp_note";
/** The signed "page made at" stamp. */
export const STAMP_FIELD = "formStamp";
/** The field Cloudflare's widget adds to the form by itself. */
export const TURNSTILE_FIELD = "cf-turnstile-response";

export const SPAM_RULES = {
  minFillMs: 4_000,
  maxStampAgeMs: 24 * 3_600_000,
  maxPerIpPerHour: 3, // a 4th application from one IP within an hour is held
  maxTrialsPerIpPerDay: 1, // a 2nd trial from one IP within 24 h is held
  maxEmailRepeatsPerHour: 2, // the same email sent a 3rd time within an hour is held
  gmailMaxDots: 2, // 3+ dots in a Gmail name is held
} as const;

/** Why an application was held, in the Back Room's words. */
export const SPAM_REASON_LABELS = {
  honeypot: "Filled the hidden field (bot)",
  stamp_missing: "Form sent without its page stamp",
  stamp_invalid: "Form stamp was forged",
  too_fast: "Sent in under 4 seconds",
  too_old: "Form page was over a day old",
  rate_ip: "4+ applications from one connection within an hour",
  rate_ip_trial: "2nd trial from one connection within a day",
  rate_email: "Same email sent 3+ times within an hour",
  handle_random: "Handle looks like random letters",
  email_random: "Email name looks like random letters",
  gmail_dots: "Gmail address with 3+ dots in its name",
  turnstile: "Failed the Cloudflare check",
  team: "Marked spam by the team",
} as const;
export type SpamReason = keyof typeof SPAM_REASON_LABELS;

export function spamReasonLabel(r: string): string {
  return (SPAM_REASON_LABELS as Record<string, string>)[r] ?? r;
}

/* ------------------------------------------------------------ secrets */

/**
 * The form-signing key: derived from a secret the app already has (CLERK_SECRET_KEY), so there is
 * nothing new to set. Null when there is no secret (then the stamp check is skipped, never failed).
 */
export function formSecret(base: string | undefined | null = process.env.CLERK_SECRET_KEY): Buffer | null {
  if (!base) return null;
  return createHmac("sha256", base).update("the-key/apply-form/v1").digest();
}

const b64url = (b: Buffer) => b.toString("base64url");

/**
 * The "count this application" ticket (Dec 26 2026). Every application that lands on "You're in line"
 * gets the same-looking short cookie; only an accepted one carries a real signature. Held (bot-check)
 * applications get random bytes of the same shape, so a bot sees no difference, and the apply page
 * sends Meta a Lead only when the signature checks out.
 */
export const LEAD_COOKIE = "k_ap";
const LEAD_SIG_LEN = 22;
export function leadTicket(secret: Buffer | null, accepted: boolean): string | null {
  if (!secret) return null;
  const nonce = b64url(randomBytes(9));
  const sig = accepted ? b64url(createHmac("sha256", secret).update(`lead:${nonce}`).digest()).slice(0, LEAD_SIG_LEN) : b64url(randomBytes(17)).slice(0, LEAD_SIG_LEN);
  return `${nonce}.${sig}`;
}
export function leadTicketOk(secret: Buffer | null, value: string | null | undefined): boolean {
  if (!secret || !value) return false;
  const m = /^([A-Za-z0-9_-]{12})\.([A-Za-z0-9_-]{22})$/.exec(value);
  if (!m) return false;
  const want = Buffer.from(b64url(createHmac("sha256", secret).update(`lead:${m[1]}`).digest()).slice(0, LEAD_SIG_LEN));
  const got = Buffer.from(m[2]);
  return want.length === got.length && timingSafeEqual(want, got);
}

/** "<ms>.<sig>": when the page was made, signed. */
export function signFormStamp(nowMs: number, secret: Buffer | null): string {
  if (!secret) return "";
  const ts = String(Math.floor(nowMs));
  return `${ts}.${b64url(createHmac("sha256", secret).update(`stamp:${ts}`).digest())}`;
}

export type StampCheck = "ok" | "skipped" | "stamp_missing" | "stamp_invalid" | "too_fast" | "too_old";

export function checkFormStamp(stamp: string | null | undefined, nowMs: number, secret: Buffer | null): StampCheck {
  if (!secret) return "skipped";
  if (!stamp) return "stamp_missing";
  const m = /^(\d{10,16})\.([A-Za-z0-9_-]{20,})$/.exec(stamp.trim());
  if (!m) return "stamp_invalid";
  const want = createHmac("sha256", secret).update(`stamp:${m[1]}`).digest();
  let given: Buffer;
  try {
    given = Buffer.from(m[2], "base64url");
  } catch {
    return "stamp_invalid";
  }
  if (given.length !== want.length || !timingSafeEqual(given, want)) return "stamp_invalid";
  const age = nowMs - Number(m[1]);
  if (age < SPAM_RULES.minFillMs) return "too_fast"; // also a stamp from the future
  if (age > SPAM_RULES.maxStampAgeMs) return "too_old";
  return "ok";
}

/* ----------------------------------------------------------------- IP */

/** The client's IP: the first hop of x-forwarded-for (Vercel sets it), else x-real-ip. */
export function clientIp(h: { get(name: string): string | null }): string | null {
  const first = (h.get("x-forwarded-for") ?? "").split(",")[0]?.trim();
  const ip = first || (h.get("x-real-ip") ?? "").trim();
  return ip ? ip.slice(0, 64) : null;
}

/** IPs and emails are only ever kept as a keyed hash (never raw). */
export function hashFor(kind: "ip" | "email", value: string | null | undefined, secret: Buffer | null): string | null {
  if (!value) return null;
  const v = value.trim().toLowerCase();
  const h = secret ? createHmac("sha256", secret).update(`${kind}:${v}`) : createHash("sha256").update(`the-key:${kind}:${v}`);
  return h.digest("base64url").slice(0, 32);
}

/* ---------------------------------------------------------- heuristics */

/**
 * Letter pairs that (almost) never occur inside English words or names. Random strings hit them
 * often; real handles, even run-together words, almost never do. No pairs with x: creators use x as a
 * joiner ("lipsxkiss", "katiexmakeup").
 */
const RARE_PAIRS = new Set(
  (
    "bq bz cj cv dq fq fz gq gz hq hz jb jc jd jf jg jh jk jl jm jn jp jq jr js jt jv jw jz " +
    "kq kz mq mz pq pz qa qb qc qd qe qf qg qh qj qk ql qm qn qo qp qq qr qs qt qv qw qy qz " +
    "tq vb vc vd vf vg vh vj vk vm vn vp vq vt vw vz wj wq wv wz yq yy zb zc zf zg zj zk zp zq zr zv zw"
  ).split(" "),
);
const VOWELS = new Set("aeiouy"); // y counts as a vowel here (rhythm, gym): the conservative choice

function longestConsonantRun(s: string): number {
  let best = 0;
  let cur = 0;
  for (const ch of s) {
    cur = VOWELS.has(ch) ? 0 : cur + 1;
    if (cur > best) best = cur;
  }
  return best;
}

function rarePairs(s: string): number {
  let n = 0;
  for (let i = 0; i + 1 < s.length; i++) if (RARE_PAIRS.has(s.slice(i, i + 2))) n++;
  return n;
}

/**
 * One letters-only run looks like random typing. Conservative on purpose (a held real person can be
 * let in with one tap, but it costs them a day): only runs of 8+ letters, and only when
 *  - 7+ consonants in a row, or
 *  - 5+ consonants in a row AND a pair that English never has, or
 *  - 3+ pairs that English never has.
 */
export function randomLetters(run: string): boolean {
  const s = run.toLowerCase();
  if (s.length < 8 || /[^a-z]/.test(s)) return false;
  const runLen = longestConsonantRun(s);
  const rare = rarePairs(s);
  return runLen >= 7 || (runLen >= 5 && rare >= 1) || rare >= 3;
}

/** A handle that looks like random letters ("koqkoytndoqtsdwrkgymd"). Dots, digits and underscores split it into words. */
export function gibberishHandle(handle: string | null | undefined): boolean {
  if (!handle) return false;
  return handle
    .toLowerCase()
    .replace(/^@/, "")
    .split(/[^a-z]+/)
    .some(randomLetters);
}

const GMAIL = new Set(["gmail.com", "googlemail.com"]);

function splitEmail(email: string): { local: string; domain: string } | null {
  const at = email.lastIndexOf("@");
  if (at <= 0) return null;
  return { local: email.slice(0, at).toLowerCase().split("+")[0], domain: email.slice(at + 1).toLowerCase() };
}

/** "i.j.ugugu.x.a.2.63@gmail.com": Gmail ignores dots, so bots sprinkle them to reuse one inbox. 3+ dots = held. */
export function dottyGmail(email: string | null | undefined): boolean {
  const e = email ? splitEmail(email) : null;
  if (!e || !GMAIL.has(e.domain)) return false;
  return (e.local.match(/\./g)?.length ?? 0) > SPAM_RULES.gmailMaxDots;
}

/** An email name that looks like random letters. Gmail's ignored dots are taken out first. */
export function randomEmailLocal(email: string | null | undefined): boolean {
  const e = email ? splitEmail(email) : null;
  if (!e) return false;
  const local = GMAIL.has(e.domain) ? e.local.replace(/\./g, "") : e.local;
  return local.split(/[^a-z]+/).some(randomLetters);
}

/* ------------------------------------------------------------- verdict */

export interface RateCounts {
  /** Earlier applications from this IP in the last hour (any outcome, honeypot hits too). */
  ipLastHour: number;
  /** Earlier trials started from this IP in the last 24 h. */
  ipTrialsLastDay: number;
  /** Times this email was sent before, in the last hour. */
  emailLastHour: number;
}

export type TurnstileResult = "ok" | "fail" | "off" | "error";

export interface ScreenInput {
  honeypot: string | null;
  stamp: StampCheck;
  rate: RateCounts | null; // null = no IP and no email to count by
  handle: string | null;
  email: string | null;
  /** Would this application start a trial if it were clean (0 proofs)? */
  wouldTrial: boolean;
  turnstile: TurnstileResult;
}

export type SpamVerdict = { kind: "clean"; reasons: [] } | { kind: "honeypot"; reasons: ["honeypot"] } | { kind: "suspect"; reasons: SpamReason[] };

/** Every check together. Honeypot wins outright (silent); any other hit = held for review. */
export function spamVerdict(v: ScreenInput): SpamVerdict {
  if (v.honeypot && v.honeypot.trim()) return { kind: "honeypot", reasons: ["honeypot"] };
  const r: SpamReason[] = [];
  if (v.stamp !== "ok" && v.stamp !== "skipped") r.push(v.stamp);
  if (v.rate) {
    if (v.rate.ipLastHour >= SPAM_RULES.maxPerIpPerHour) r.push("rate_ip");
    if (v.wouldTrial && v.rate.ipTrialsLastDay >= SPAM_RULES.maxTrialsPerIpPerDay) r.push("rate_ip_trial");
    if (v.rate.emailLastHour >= SPAM_RULES.maxEmailRepeatsPerHour) r.push("rate_email");
  }
  if (gibberishHandle(v.handle)) r.push("handle_random");
  if (dottyGmail(v.email)) r.push("gmail_dots");
  if (randomEmailLocal(v.email)) r.push("email_random");
  // A failed Cloudflare check alone never holds: real phones fail it too (expired or stuck token, Dec 10 2026).
  // It only adds weight when another check already caught something.
  if (v.turnstile === "fail" && r.length) r.push("turnstile");
  return r.length ? { kind: "suspect", reasons: r } : { kind: "clean", reasons: [] };
}

/* ----------------------------------------------------------- Turnstile */

export const TURNSTILE_SCRIPT = "https://challenges.cloudflare.com/turnstile/v0/api.js";
export const TURNSTILE_VERIFY = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

/** Turnstile is on only when both keys are set. */
export function turnstileKeys(env: Record<string, string | undefined> = process.env): { siteKey: string; secret: string } | null {
  const siteKey = env.NEXT_PUBLIC_TURNSTILE_SITE_KEY?.trim();
  const secret = env.TURNSTILE_SECRET_KEY?.trim();
  return siteKey && secret ? { siteKey, secret } : null;
}

/**
 * Cloudflare's server-side check. "off" when the keys are not set. "fail" when Cloudflare says no (or the
 * token is missing). "error" when Cloudflare could not be reached: NOT held for it (a Cloudflare outage must
 * not hold every real applicant); the other checks still run.
 */
export async function verifyTurnstile(
  token: string | null,
  ip: string | null,
  opts: { secret: string | null; fetch?: typeof fetch; timeoutMs?: number },
): Promise<TurnstileResult> {
  if (!opts.secret) return "off";
  if (!token) return "fail";
  const body = new URLSearchParams({ secret: opts.secret, response: token.slice(0, 2_048) });
  if (ip) body.set("remoteip", ip);
  try {
    const res = await (opts.fetch ?? fetch)(TURNSTILE_VERIFY, { method: "POST", body, signal: AbortSignal.timeout(opts.timeoutMs ?? 5_000) });
    if (!res.ok) return "error";
    const json = (await res.json()) as { success?: boolean; "error-codes"?: string[] };
    if (json.success !== true) console.warn("[key.apply] turnstile fail", json["error-codes"] ?? []);
    return json.success === true ? "ok" : "fail";
  } catch {
    return "error";
  }
}
