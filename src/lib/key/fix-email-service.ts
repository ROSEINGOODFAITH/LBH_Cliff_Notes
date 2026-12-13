/**
 * Back Room → Members & Keys → "Approved · not signed up yet" → Edit email (David, Dec 12 2026).
 *
 * An applicant mistyped their email ("gmail.comt"), so their Key or trial email never arrived and
 * their trial code was tied to a Shopify customer that isn't them. One tap fixes all of it:
 *   1. the application's email is corrected (one guarded UPDATE: a double tap changes it once);
 *   2. a trial: the SAME code is tied to the corrected email's Shopify customer (never a second
 *      code), and the trial email is sent again to the corrected address with the same link;
 *   3. an approval: a fresh Key is made and emailed to the corrected address (the Back Room
 *      "Resend" path, which retires the old link).
 * Only an application that is decided and not joined yet. Nothing is deleted.
 */
import { and, eq, isNotNull, isNull, ne, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { keyInvites, keyMembers, keyWaitlist } from "@/db/schema";
import { keyEmail, keyShopify, type ClerkInviteAdapter, type KeyEmailAdapter, type KeyShopifyAdapter } from "./adapters";
import { KEY_CONFIG } from "./config";
import { buildTrialEmail, trialScreenUrl, trialShopUrl } from "./filter";
import { NOT_NOW_TRIAL_NOTE } from "./filter-service";
import { inviteFromWaitlist } from "./service";

export type FixEmailResult =
  | { kind: "fixed"; was: "trial" | "invited"; email: string; emailed: boolean; emailError: string | null; codeMoved: boolean | null; codeNote: string | null }
  | { kind: "bad_email" | "same" | "taken" | "joined" | "not_pending" | "not_found" | "changed"; email: string | null };

/** A plain, strict-enough check: one @, a dot in the domain, a 2+ letter ending, no spaces. */
export function looksLikeEmail(v: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[a-z]{2,24}$/i.test(v) && v.length <= 254;
}

export async function fixApplicantEmail(
  waitlistId: string,
  rawEmail: string | null,
  deps: { origin: string; shopify?: KeyShopifyAdapter; mailer?: KeyEmailAdapter; clerk?: ClerkInviteAdapter; now?: Date },
): Promise<FixEmailResult> {
  const email = (rawEmail ?? "").trim().toLowerCase();
  if (!looksLikeEmail(email)) return { kind: "bad_email", email: email || null };
  const [row] = await db.select().from(keyWaitlist).where(eq(keyWaitlist.id, waitlistId)).limit(1);
  if (!row) return { kind: "not_found", email: null };
  const old = row.email;
  if (old.trim().toLowerCase() === email) return { kind: "same", email };
  if (row.status !== "trial" && row.status !== "invited") return { kind: "not_pending", email: old };

  // Already joined (a house link of theirs was used, or a member has the old email): the account is theirs to change.
  const usedLink = await db
    .select({ id: keyInvites.id })
    .from(keyInvites)
    .where(and(eq(keyInvites.waitlistId, row.id), isNull(keyInvites.inviterId), or(eq(keyInvites.status, "used"), isNotNull(keyInvites.usedAt))))
    .limit(1);
  const [oldMember] = await db.select({ id: keyMembers.id }).from(keyMembers).where(sql`lower(${keyMembers.email}) = ${old.trim().toLowerCase()}`).limit(1);
  if (usedLink.length || oldMember) return { kind: "joined", email: old };

  // The corrected email must not be someone else's application or account.
  const [otherRow] = await db.select({ id: keyWaitlist.id }).from(keyWaitlist).where(and(sql`lower(${keyWaitlist.email}) = ${email}`, ne(keyWaitlist.id, row.id))).limit(1);
  const [otherMember] = await db.select({ id: keyMembers.id }).from(keyMembers).where(sql`lower(${keyMembers.email}) = ${email}`).limit(1);
  if (otherRow || otherMember) return { kind: "taken", email };

  let claimed: Array<{ id: string }>;
  try {
    claimed = await db
      .update(keyWaitlist)
      .set({ email })
      .where(and(eq(keyWaitlist.id, row.id), eq(keyWaitlist.email, old), eq(keyWaitlist.status, row.status)))
      .returning({ id: keyWaitlist.id });
  } catch {
    return { kind: "taken", email }; // the unique index: someone applied with it this very second
  }
  if (!claimed.length) return { kind: "changed", email: old };

  if (row.status === "invited") {
    // A fresh Key to the corrected address; the old link is retired by the Resend path.
    const res = await inviteFromWaitlist(row.id, row.inviteId ?? null, deps.origin, { mailer: deps.mailer, clerk: deps.clerk, now: deps.now ? () => deps.now! : undefined });
    if (!res.ok) return { kind: "fixed", was: "invited", email, emailed: false, emailError: "Their application was not found for the resend.", codeMoved: null, codeNote: null };
    return { kind: "fixed", was: "invited", email, emailed: res.email === "sent", emailError: res.email === "sent" ? null : (res.emailError ?? "The Key email was not sent."), codeMoved: null, codeNote: null };
  }

  // A trial: the same code, now for the right person.
  let codeMoved: boolean | null = null;
  let codeNote: string | null = null;
  if (row.trialCode && row.trialDiscountId) {
    const moved = await (deps.shopify ?? keyShopify())
      .retargetTrialDiscount({ discountId: row.trialDiscountId, code: row.trialCode, oldEmail: old, newEmail: email, name: row.name })
      .catch((e) => ({ ok: false, ref: null, tiedToEmail: false, message: e instanceof Error ? e.message : "Shopify call failed.", mock: false }));
    codeMoved = moved.ok;
    codeNote = moved.mock ? "Mock: not changed in Shopify." : moved.ok ? null : `Email fixed, but Shopify could not move the code to it: ${moved.message}`.slice(0, 300);
    await db.update(keyWaitlist).set({ trialCodeNote: codeNote }).where(eq(keyWaitlist.id, row.id));
  }

  let emailed = false;
  let emailError: string | null = null;
  const [invite] = row.inviteId ? await db.select().from(keyInvites).where(eq(keyInvites.id, row.inviteId)).limit(1) : [];
  if (!invite) emailError = "Their trial link was not found, so no email was sent.";
  else {
    const notNow = (invite.note ?? "").startsWith(NOT_NOW_TRIAL_NOTE);
    const hasCode = Boolean(row.trialCode);
    try {
      const msg = buildTrialEmail({
        code: hasCode ? row.trialCode : null,
        shopUrl: hasCode ? trialShopUrl(row.trialCode!) : null,
        accountUrl: `${deps.origin.replace(/\/+$/, "")}/key/i/${invite.token}`,
        trialUrl: trialScreenUrl(deps.origin, invite.token),
        codeEndsAt: hasCode ? row.trialCodeEndsAt : null,
        intro: notNow ? KEY_CONFIG.apply.trial.notNowLine : null,
      });
      const res = await (deps.mailer ?? keyEmail()).send({ to: email, ...msg });
      emailed = res.sent;
      emailError = res.sent ? null : res.reason.slice(0, 300);
    } catch (e) {
      emailError = (e instanceof Error ? e.message : "The email could not be sent.").slice(0, 300);
    }
    await db
      .update(keyInvites)
      .set({ note: `${notNow ? NOT_NOW_TRIAL_NOTE : "trial:"}${email}`, emailStatus: emailed ? "sent" : "failed", emailError, emailedAt: emailed ? (deps.now ?? new Date()) : invite.emailedAt })
      .where(eq(keyInvites.id, invite.id));
  }
  return { kind: "fixed", was: "trial", email, emailed, emailError, codeMoved, codeNote };
}

/** The one line the Back Room shows after the tap. */
export function fixEmailMessage(r: FixEmailResult): string {
  switch (r.kind) {
    case "fixed": {
      const sent = r.emailed ? `${r.was === "trial" ? "Trial email" : "A fresh Key"} sent to ${r.email}.` : `Email changed to ${r.email}, but the email did not send${r.emailError ? `: ${r.emailError}` : "."}`;
      const code = r.codeMoved === false ? ` ${r.codeNote ?? "The trial code could not be moved in Shopify."}` : r.codeMoved ? " Their trial code now works for that email." : "";
      return `${sent}${code}`;
    }
    case "bad_email":
      return "That doesn't look like an email address. Nothing changed.";
    case "same":
      return "That is already their email. Nothing changed.";
    case "taken":
      return `${r.email} already belongs to another application or member. Nothing changed.`;
    case "joined":
      return "They already signed up, so their account email is theirs to change. Nothing changed.";
    case "not_pending":
      return "Only someone who is approved or in the trial, and not signed up yet, can be fixed here.";
    case "changed":
      return "That application just changed. Refresh and try again.";
    default:
      return "Application not found.";
  }
}
