/**
 * Pre-built accounts — pure rules (no database, no network; both are injected).
 * Unit tested in tests/key-prebuilt.test.ts.
 *
 * "Add a creator" in the Back Room makes a pre-approved entry exactly as if
 * the person had applied and the admin had tapped Approve (same one-time
 * link, same email, same short sign-up). On top of that the admin can pre-set:
 *
 *   - the code they ALREADY use (a "carried-over" code). At sign-up it becomes
 *     their main code in The Key. It already exists in Shopify, so The Key
 *     never creates it, changes it or switches it off there;
 *   - their link word;
 *   - their own commission rates (see rates.ts);
 *   - that they are moving over from Simple Affiliate, which keeps a reminder
 *     on screen until someone confirms they were switched off there, so the
 *     same sale is never paid twice.
 *
 * Nothing here names a person, and nothing here logs an email, a link or a code.
 */
import { SENT_BY_HAND } from "./approval";
import { KEY_CONFIG } from "./config";
import { parseHandleInput } from "./handles";
import { parseRatePercent, rateLabel } from "./rates";
import { STOREFRONT_TAKEN_MESSAGE } from "./storefront-words";
import { codeFor, validateVanity, vanityCandidates } from "./vanity";
import type { KeyEmailAdapter } from "./adapters/email";

/* ------------------------------------------------------------------ words */

export type CarriedFrom = "simple_affiliate" | "existing";

export const SIMPLE_AFFILIATE = "simple_affiliate" as const;

/** The standing reminder for someone moved over from Simple Affiliate, and the button that clears it. */
export const SIMPLE_AFFILIATE_REMINDER = "Moved from Simple Affiliate. Remove or pause them there so they are not paid twice.";
export const SIMPLE_AFFILIATE_DONE_LABEL = "Done in Simple Affiliate";
/** The one-line hint under "Code they already use". */
export const CARRIED_CODE_HINT = "Only enter a code that already works at checkout. A code that is expired or gives 0% off is not carried over: leave this empty and they get a new code here.";

/** "Email them now" off: nothing is sent, and the page says so plainly. Never touches the network. */
export const byHandMailer: KeyEmailAdapter = {
  live: false,
  async send() {
    return { sent: false, reason: SENT_BY_HAND };
  },
};

/** Small tags for the Waitlist and Members lists. */
export function prebuiltTags(pre: { movedFrom?: string | null } | null | undefined): string[] {
  if (!pre) return [];
  return pre.movedFrom === SIMPLE_AFFILIATE ? ["Added by you", "Moved from Simple Affiliate"] : ["Added by you"];
}

/** Where the Simple Affiliate reminder stands for one pre-built person. */
export function movedState(pre: { movedFrom?: string | null; movedConfirmedAt?: Date | null } | null | undefined): "none" | "open" | "done" {
  if (!pre || pre.movedFrom !== SIMPLE_AFFILIATE) return "none";
  return pre.movedConfirmedAt ? "done" : "open";
}

/**
 * "Done in Simple Affiliate": who confirmed, and when. Null when there is
 * nothing to confirm or it was already confirmed (the first confirmation stands).
 */
export function movedConfirmation(pre: { movedFrom?: string | null; movedConfirmedAt?: Date | null } | null | undefined, by: string, now: Date = new Date()): { movedConfirmedBy: string; movedConfirmedAt: Date } | null {
  if (movedState(pre) !== "open") return null;
  return { movedConfirmedBy: by.trim().slice(0, 200) || "team", movedConfirmedAt: now };
}

/* -------------------------------------------------------- carried-over codes */

export type CodeCheck = { ok: true; code: string } | { ok: false; reason: string };

/**
 * A code the creator already uses, as typed. Stored UPPERCASE: Shopify treats
 * codes without regard to case and the order webhook is uppercased before it
 * is matched (shopify-order.ts), so "sunny10", "Sunny10" and "SUNNY10" are
 * one code everywhere.
 */
export function normalizeCarriedCode(raw: string | null | undefined): CodeCheck {
  const code = (raw ?? "").trim().toUpperCase();
  if (!/^[A-Z0-9][A-Z0-9_-]{2,29}$/.test(code)) return { ok: false, reason: "A code is 3 to 30 letters or numbers, with no spaces." };
  return { ok: true, code };
}

/**
 * Would this word's own per-post codes run into this code? A per-post code is
 * the word plus the post number (JULES3), so the code GLOW25 can never share
 * a creator with the word "glow": post 25 would ask for the same code.
 */
export function wordCollidesWithCode(word: string, code: string): boolean {
  return new RegExp(`^${word.toUpperCase()}[0-9]+$`).test(code.toUpperCase());
}

/** The word whose per-post codes look like this code (GLOW25 → "glow"), or null. */
export function perPostWordOf(code: string): string | null {
  const m = /^([A-Z]{3,20})[0-9]+$/.exec(code.toUpperCase());
  return m ? m[1].toLowerCase() : null;
}

/**
 * Link words to try for a pre-built creator, best first: the code itself when
 * it is letters only (MIRAGLOW → miraglow), then the usual picks from their
 * handles and name. Words that would collide with the code are left out.
 */
export function presetWordCandidates(v: { code: string | null; tiktokHandle: string | null; igHandle: string | null; name: string | null }): string[] {
  const out: string[] = [];
  const add = (w: string) => {
    const check = validateVanity(w);
    if (check.ok && !out.includes(check.word) && !(v.code && wordCollidesWithCode(check.word, v.code))) out.push(check.word);
  };
  if (v.code && /^[A-Z]+$/.test(v.code)) add(v.code.toLowerCase());
  for (const w of vanityCandidates([v.tiktokHandle, v.igHandle], v.name)) add(w);
  return out;
}

/** A Shopify discount id as typed: the full gid or just its number. */
export function normalizeDiscountId(raw: string | null | undefined): { ok: true; id: string | null } | { ok: false; reason: string } {
  const text = (raw ?? "").trim();
  if (!text) return { ok: true, id: null };
  const m = /^(?:gid:\/\/shopify\/(Discount(?:Code|Automatic)?Node)\/)?(\d{5,20})$/.exec(text);
  if (!m) return { ok: false, reason: "That doesn't look like a Shopify discount ID. Paste it as gid://shopify/DiscountCodeNode/123… or leave it empty." };
  return { ok: true, id: `gid://shopify/${m[1] ?? "DiscountCodeNode"}/${m[2]}` };
}

/** "25", "25%" or "25% off" → 2500. Anything else is a note for the admin, not a number. */
export function discountPercentBps(note: string | null | undefined): number | null {
  const m = /^\s*(\d{1,3}(?:\.\d{1,2})?)\s*%?(?:\s*off)?\s*$/i.exec(note ?? "");
  if (!m) return null;
  const bps = Math.round(Number.parseFloat(m[1]) * 100);
  return bps > 0 && bps <= 10_000 ? bps : null;
}

/**
 * What a creator's audience gets with their main code, in a few words:
 * "10% off" for a code The Key made, the carried-over code's own discount when
 * the admin gave it as a percent, otherwise "the same discount as before".
 */
export function shopperOfferLabel(link: { carriedFrom?: string | null; carriedPercentBps?: number | null } | null | undefined): string {
  if (!link?.carriedFrom) return `${rateLabel(KEY_CONFIG.shopperDiscountRate)} off`;
  return link.carriedPercentBps ? `${rateLabel(link.carriedPercentBps / 10_000)} off` : "the same discount as before";
}

/**
 * Does this code still have to be created in Shopify by The Key? Never for a
 * carried-over code: it already exists there, made by someone else. Anything
 * that syncs codes to Shopify must ask this first.
 */
export function linkNeedsShopifyCode(link: { carriedFrom?: string | null }): boolean {
  return !link.carriedFrom;
}

/**
 * The one place a new link's discount code is created in Shopify (through the
 * adapter; a mock unless Shopify is connected). A carried-over code is never
 * sent. Returns Shopify's reference for the new code, or null.
 */
export async function shopifyCodeForNewLink(
  link: { code: string; expiresAt: Date | null; carriedFrom?: string | null },
  shopify: { createDiscountCode(d: { code: string; percentOff: number; startsAt: Date; endsAt: Date | null }): Promise<{ ok: boolean; ref: string | null }> },
  now: Date = new Date(),
): Promise<string | null> {
  if (!linkNeedsShopifyCode(link)) return null;
  const res = await shopify.createDiscountCode({ code: link.code, percentOff: KEY_CONFIG.shopperDiscountRate, startsAt: now, endsAt: link.expiresAt });
  return res.ok && res.ref ? res.ref : null;
}

/* ------------------------------------------------------- the "Add a creator" form */

export interface PrebuiltInput {
  name: string | null;
  email: string;
  tiktokHandle: string | null;
  igHandle: string | null;
  /** The code they already use (uppercase), or null: a new code is made at sign-up. */
  code: string | null;
  /** The link word the admin typed, or null: the first free candidate is used. */
  word: string | null;
  /** Words to try when none was typed, best first. */
  wordCandidates: string[];
  shopifyDiscountId: string | null;
  discountNote: string | null;
  discountPercentBps: number | null;
  commissionRateBps: number | null;
  ultaReceiptRateBps: number | null;
  fromSimpleAffiliate: boolean;
  emailNow: boolean;
}

export type PrebuiltFormFields = Partial<Record<"name" | "email" | "tiktok" | "instagram" | "code" | "word" | "discount" | "linkRate" | "ultaRate" | "shopifyDiscountId", string | null>> & { fromSimpleAffiliate?: boolean; emailNow?: boolean };

const text = (v: string | null | undefined, max = 200) => {
  const t = (v ?? "").trim().slice(0, max);
  return t.length ? t : null;
};

/** Read the form. Every problem comes back as one plain sentence. */
export function parsePrebuiltForm(f: PrebuiltFormFields): { ok: true; value: PrebuiltInput } | { ok: false; errors: string[] } {
  const errors: string[] = [];
  const email = (f.email ?? "").trim().toLowerCase();
  if (!email) errors.push("Add their email. The Key is tied to it.");
  else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 200) errors.push("That email doesn't look right.");

  // A pasted profile link names its own platform, whichever box it was put in.
  const boxes = [
    { raw: text(f.tiktok), parsed: parseHandleInput(f.tiktok, "tiktok"), label: "TikTok" },
    { raw: text(f.instagram), parsed: parseHandleInput(f.instagram, "instagram"), label: "Instagram" },
  ];
  for (const b of boxes) if (b.raw && !b.parsed.handle) errors.push(`That ${b.label} handle doesn't look right. Type it like @name, or paste their profile link.`);
  const tiktokHandle = boxes.find((b) => b.parsed.handle && b.parsed.platform === "tiktok")?.parsed.handle ?? null;
  const igHandle = boxes.find((b) => b.parsed.handle && b.parsed.platform === "instagram")?.parsed.handle ?? null;

  let code: string | null = null;
  if (text(f.code)) {
    const c = normalizeCarriedCode(f.code);
    if (c.ok) code = c.code;
    else errors.push(c.reason);
  }

  let word: string | null = null;
  if (text(f.word)) {
    const w = validateVanity(f.word ?? "");
    if (!w.ok) errors.push(`Link word: ${w.reason}`);
    else if (code && wordCollidesWithCode(w.word, code)) errors.push(`Pick a different link word. With “${w.word}”, one of their per-post codes would be ${code} too.`);
    else word = w.word;
  }

  const link = parseRatePercent(f.linkRate, "The link and code rate");
  if (!link.ok) errors.push(link.reason);
  const ulta = parseRatePercent(f.ultaRate, "The Ulta receipt rate");
  if (!ulta.ok) errors.push(ulta.reason);

  const discount = normalizeDiscountId(f.shopifyDiscountId);
  if (!discount.ok) errors.push(discount.reason);
  else if (discount.id && !code) errors.push("A Shopify discount ID only goes with a code they already use.");

  const name = text(f.name, 120);
  const discountNote = text(f.discount, 200);
  if (errors.length || !link.ok || !ulta.ok || !discount.ok) return { ok: false, errors };
  return {
    ok: true,
    value: {
      name,
      email,
      tiktokHandle,
      igHandle,
      code,
      word,
      wordCandidates: presetWordCandidates({ code, tiktokHandle, igHandle, name }),
      shopifyDiscountId: discount.id,
      discountNote,
      discountPercentBps: discountPercentBps(discountNote),
      commissionRateBps: link.bps,
      ultaReceiptRateBps: ulta.bps,
      fromSimpleAffiliate: f.fromSimpleAffiliate !== false,
      emailNow: f.emailNow !== false,
    },
  };
}

/* ------------------------------------------------------------- adding them */

/** Who already has a code or a word. `pending` = set aside for someone who has not signed up yet. */
export interface PrebuiltOwner {
  label: string;
  pending: boolean;
}

/** The database side of "Add a creator". Every lookup is case-insensitive. */
export interface PrebuiltStore {
  /** A member with this email, if any. */
  memberByEmail(email: string): Promise<{ label: string } | null>;
  /** The waitlist entry with this email, if any. */
  waitlistByEmail(email: string): Promise<{ id: string; status: string; inviteId: string | null; joined: boolean } | null>;
  /** Who else has this code: a member's code (live or switched off), or one set aside for someone not signed up yet. */
  codeOwner(code: string, exceptEmail: string): Promise<PrebuiltOwner | null>;
  /**
   * Who else has this word: a member's word, the code that word makes, a word
   * or code set aside for someone not signed up yet, or a carried-over code
   * that looks like one of this word's per-post codes.
   */
  wordOwner(word: string, exceptEmail: string): Promise<PrebuiltOwner | null>;
  /** Save the entry (new, or on top of an application that was still waiting) with everything pre-set. */
  save(entry: PrebuiltInput & { by: string }, existingWaitlistId: string | null): Promise<{ waitlistId: string; inviteId: string | null }>;
}

export interface AddPrebuiltDeps {
  store: PrebuiltStore;
  /** Is the word taken on laurelbathhouse.com (a real page or a Shopify URL redirect)? Left out = not checked. */
  storefrontTaken?(word: string): Promise<boolean>;
  /** The normal approval: make the one-time link and (unless emailNow is off) email it. */
  approve(waitlistId: string, expectedInviteId: string | null, emailNow: boolean): Promise<{ ok: true; inviteId: string; email: "sent" | "failed" | "unchanged" } | { ok: false }>;
}

export type AddPrebuiltResult = { ok: false; errors: string[] } | { ok: true; waitlistId: string; inviteId: string; email: "sent" | "failed" | "unchanged"; word: string | null; code: string | null };

/**
 * "Add a creator": check for duplicates, save the entry with what was pre-set,
 * then approve it the normal way. Nothing is saved when a check fails.
 */
export async function addPrebuilt(input: PrebuiltInput, by: string, deps: AddPrebuiltDeps): Promise<AddPrebuiltResult> {
  const { store } = deps;
  const errors: string[] = [];

  const member = await store.memberByEmail(input.email);
  if (member) return { ok: false, errors: [`${input.email} is already a member (${member.label}). Find them in Members & Keys.`] };
  const existing = await store.waitlistByEmail(input.email);
  if (existing?.joined) return { ok: false, errors: [`${input.email} has already joined. Find them in Members & Keys.`] };
  if (existing?.status === "invited") return { ok: false, errors: [`${input.email} already has a Key waiting. Find them on the Waitlist and tap Resend.`] };

  if (input.code) {
    const owner = await store.codeOwner(input.code, input.email);
    if (owner) errors.push(owner.pending ? `${input.code} is already set aside for ${owner.label}. A code can belong to one creator.` : `${input.code} already belongs to ${owner.label}. A code can belong to one creator.`);
    const base = perPostWordOf(input.code);
    const clash = base ? await store.wordOwner(base, input.email) : null;
    if (!owner && clash) errors.push(`${input.code} looks like one of ${clash.label}'s per-post codes, so it can't be carried over.`);
  }

  let word = input.word;
  if (word) {
    const owner = await store.wordOwner(word, input.email);
    // The lookup leaves out this person's own entry, so their own code may spell their word (MIRAGLOW ↔ miraglow).
    if (owner) errors.push(`The link word “${word}” is taken (${owner.label}). Pick another.`);
    else if (await deps.storefrontTaken?.(word)) errors.push(`Link word: ${STOREFRONT_TAKEN_MESSAGE}`);
  } else {
    for (const candidate of input.wordCandidates) {
      if (!(await store.wordOwner(candidate, input.email)) && !(await deps.storefrontTaken?.(candidate))) {
        word = candidate;
        break;
      }
    }
  }
  if (errors.length) return { ok: false, errors };

  const saved = await store.save({ ...input, word, by }, existing?.id ?? null);
  const approved = await deps.approve(saved.waitlistId, saved.inviteId, input.emailNow);
  if (!approved.ok) return { ok: false, errors: ["They were saved, but their Key could not be made. Find them on the Waitlist and tap Approve."] };
  return { ok: true, waitlistId: saved.waitlistId, inviteId: approved.inviteId, email: approved.email, word, code: input.code };
}

/* ------------------------------------------------------- at sign-up: their code */

export interface Preset {
  code: string | null;
  word: string | null;
  carriedFrom: CarriedFrom | null;
  discountId: string | null;
  percentBps: number | null;
}

export interface CarriedCode {
  from: CarriedFrom;
  discountId: string | null;
  percentBps: number | null;
}

export interface PresetClaimDeps {
  /** Is this word (or the code it makes) someone else's, or taken on the storefront? The member's own pre-set never counts against them. */
  wordTaken(word: string): Promise<boolean>;
  /** Give the member the word (null takes it back). False if someone else got it first. */
  setWord(word: string | null): Promise<boolean>;
  /** Make the member's main link with this code. Null if the code is already someone else's. */
  issueMainLink(v: { word: string; code: string; carried: CarriedCode | null }): Promise<{ code: string } | null>;
  /** Write down, for the admin, why the pre-set code or word could not be given. */
  note(text: string): Promise<void>;
}

/**
 * At sign-up, give a pre-built member what was set up for them: their link
 * word and, as their main code, the code they already use. A carried-over
 * code is passed along as `carried`, which is what keeps it from ever being
 * created in Shopify. Null = nothing could be given; pick a word the usual way.
 */
export async function claimPreset(member: { tiktokHandle?: string | null; igHandle?: string | null; name?: string | null }, preset: Preset, deps: PresetClaimDeps): Promise<{ word: string; code: string; carried: boolean } | null> {
  const words: string[] = [];
  for (const w of [preset.word, ...presetWordCandidates({ code: preset.code, tiktokHandle: member.tiktokHandle ?? null, igHandle: member.igHandle ?? null, name: member.name ?? null })]) {
    if (w && validateVanity(w).ok && !words.includes(w) && !(preset.code && wordCollidesWithCode(w, preset.code))) words.push(w);
  }
  const carried: CarriedCode | null = preset.code ? { from: preset.carriedFrom ?? "existing", discountId: preset.discountId, percentBps: preset.percentBps } : null;
  for (const word of words) {
    if (await deps.wordTaken(word)) continue;
    if (!(await deps.setWord(word))) continue;
    const link = await deps.issueMainLink({ word, code: preset.code ?? codeFor(word), carried });
    if (link) {
      if (preset.word && word !== preset.word) await deps.note(`The link word “${preset.word}” was taken at sign-up, so they got “${word}”.`);
      return { word, code: link.code, carried: Boolean(carried) };
    }
    if (preset.code) {
      // Someone else got the code between "Add a creator" and sign-up. Never hand out a second owner.
      await deps.note(`${preset.code} was already someone else's code at sign-up, so it was not carried over. They got a new code instead.`);
      const fresh = await deps.issueMainLink({ word, code: codeFor(word), carried: null });
      if (fresh) return { word, code: fresh.code, carried: false };
    }
    await deps.setWord(null);
  }
  return null;
}
