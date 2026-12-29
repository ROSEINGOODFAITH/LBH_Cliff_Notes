/**
 * How a creator is paid: the ONE set of rules for choosing it (Dec 29 2026).
 * Pure: no DB, no I/O. Used by My Card, the payout page (/key/payout), the Back Room's
 * "Set payout" form and the "your video is approved" email. Unit tested in tests/key-payout-choice.test.ts.
 *
 * key_members.payout_method defaults to "store_credit" with no handle, and nobody is asked during
 * sign-up (a fast-pass creator skips onboarding altogether). So "store credit" alone does not say
 * whether they chose it. From Dec 29 2026 every save of the choice (by the creator or by the team)
 * stamps `verified.payoutChosenAt` on the member (an existing JSON column: no migration). A member
 * counts as having chosen when that stamp is there, or their method is PayPal/Venmo, or a handle is
 * on file. Someone who picked store credit on My Card BEFORE Dec 29 2026 and never typed a handle
 * cannot be told apart from someone who never chose: they are asked once more.
 */
import { KEY_CONFIG, type PayoutMethod } from "./config";
import { recipientFor } from "./adapters/payouts";

/** The key inside key_members.verified that says "the payout method was chosen" (an ISO time). */
export const PAYOUT_CHOSEN_KEY = "payoutChosenAt" as const;

const METHODS = KEY_CONFIG.payouts.methods as readonly string[];
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function isPayoutMethod(v: unknown): v is PayoutMethod {
  return typeof v === "string" && METHODS.includes(v);
}

/** "PayPal" / "Venmo" / "Store credit" */
export function payoutMethodName(method: string | null | undefined): string {
  return method === "paypal" ? "PayPal" : method === "venmo" ? "Venmo" : "Store credit";
}

export type PayoutChoiceError = "paypal" | "venmo" | "missing";

/** Plain words for a refused choice. */
export const PAYOUT_CHOICE_ERROR: Record<PayoutChoiceError, string> = {
  paypal: "That doesn't look like an email. PayPal pays to an email address.",
  venmo: "Venmo pays to a US phone number or a Venmo @handle.",
  missing: "Type where to send it first.",
};

export type PayoutChoiceVerdict = { ok: true; method: PayoutMethod; handle: string | null } | { ok: false; error: PayoutChoiceError };

/**
 * Judge a payout choice before it is saved. The rules My Card always had:
 *  - an unknown method keeps the current one;
 *  - PayPal pays to an email, Venmo to a US phone or @handle: a typed value that isn't one is refused;
 *  - store credit needs nothing typed, and keeps whatever handle was on file;
 *  - nothing typed keeps the handle on file.
 * `requireHandle` (the payout page and the Back Room form): PayPal or Venmo must end up with a
 * destination a payout can really go to, so a cash method is never saved with nothing behind it.
 */
export function judgePayoutChoice(args: { method: string | null | undefined; handle: string | null | undefined; current: { payoutMethod: string; payoutHandle: string | null }; requireHandle?: boolean }): PayoutChoiceVerdict {
  const method: PayoutMethod = isPayoutMethod(args.method) ? args.method : isPayoutMethod(args.current.payoutMethod) ? args.current.payoutMethod : "store_credit";
  const typed = (args.handle ?? "").replace(/\s+/g, " ").trim().slice(0, 200) || null;
  if (method === "store_credit") return { ok: true, method, handle: args.current.payoutHandle };
  if (typed && method === "paypal" && !EMAIL_RE.test(typed)) return { ok: false, error: "paypal" };
  if (typed && method === "venmo" && !recipientFor("venmo", typed).ok) return { ok: false, error: "venmo" };
  const handle = typed ?? args.current.payoutHandle;
  if (args.requireHandle) {
    if (!handle) return { ok: false, error: "missing" };
    if (!recipientFor(method, handle).ok) return { ok: false, error: method === "paypal" ? "paypal" : "venmo" };
  }
  return { ok: true, method, handle };
}

export interface PayoutState {
  method: PayoutMethod;
  handle: string | null;
  /** They (or the team for them) picked how they are paid. False = still on the untouched default. */
  chosen: boolean;
  /** Ask them: never chose, or chose PayPal/Venmo with nothing usable on file. */
  needsChoice: boolean;
  why: "never_chose" | "no_handle" | null;
}

type MemberPayout = { payoutMethod: string; payoutHandle: string | null; verified?: unknown };

/** Where a member's payout choice stands. */
export function payoutState(m: MemberPayout): PayoutState {
  const method: PayoutMethod = isPayoutMethod(m.payoutMethod) ? m.payoutMethod : "store_credit";
  const handle = (m.payoutHandle ?? "").trim() || null;
  const stamp = m.verified && typeof m.verified === "object" ? (m.verified as Record<string, unknown>)[PAYOUT_CHOSEN_KEY] : null;
  const chosen = method !== "store_credit" || Boolean(handle) || Boolean(stamp);
  const why = method === "store_credit" ? (chosen ? null : "never_chose") : recipientFor(method, handle).ok ? null : "no_handle";
  return { method, handle, chosen, needsChoice: why !== null, why };
}

/** A handle as it may appear in an email: "name@…" for an email, the last 4 digits of a phone, a Venmo @handle as it is. */
export function maskPayoutHandle(handle: string | null | undefined): string {
  const h = (handle ?? "").trim();
  if (!h) return "";
  if (h.includes("@") && !h.startsWith("@")) return `${h.split("@")[0].slice(0, 40)}@…`;
  const digits = h.replace(/[^0-9]/g, "");
  if (/^[+()0-9.\s-]+$/.test(h) && digits.length >= 4) return `phone ending ${digits.slice(-4)}`;
  return h.startsWith("@") ? h.slice(0, 40) : `@${h.slice(0, 40)}`;
}

/** "PayPal · name@…" / "Venmo · @rae" / "Laurel Bath House store credit (+25%)": the creator's own choice, safe to email. Null while they still need to choose. */
export function payoutChoiceLabel(m: MemberPayout): string | null {
  const s = payoutState(m);
  if (s.needsChoice) return null;
  if (s.method === "store_credit") return `Laurel Bath House store credit (+${Math.round(KEY_CONFIG.payouts.storeCreditBonus * 100)}%)`;
  return `${payoutMethodName(s.method)} · ${maskPayoutHandle(s.handle)}`;
}

/** The Back Room's one line per creator: what is on file in full, or what is missing. */
export function payoutAdminLabel(m: MemberPayout): { text: string; warn: boolean } {
  const s = payoutState(m);
  if (s.why === "never_chose") return { text: "No payout method yet", warn: true };
  if (s.why === "no_handle") return { text: `${payoutMethodName(s.method)} · ${s.handle ? `"${s.handle}" won't work` : s.method === "paypal" ? "no email yet" : "no phone or @handle yet"}`, warn: true };
  return { text: s.method === "store_credit" ? "Store credit (chosen)" : `${payoutMethodName(s.method)} · ${s.handle}`, warn: false };
}
