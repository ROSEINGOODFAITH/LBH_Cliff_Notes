/**
 * THE KEY — the door's filter, the trial, the VIP List and "use it or lose
 * it" (server only, DB-backed). Every rule is in filter.ts (pure, tested);
 * this file only reads and writes. Neon HTTP has no transactions, so every
 * race-sensitive step is one guarded statement.
 *
 * Nothing here reaches the outside world on its own: the 50% code goes
 * through the Shopify adapter (mock unless Shopify is live), the emails
 * through the email adapter (off unless Gmail is connected).
 */
import { and, eq, gte, isNotNull, isNull, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { keyAttributedOrders, keyInvites, keyMembers, keyWaitlist } from "@/db/schema";
import { KEY_CONFIG } from "./config";
import { keyEmail, keyShopify, type ClerkInviteAdapter, type KeyEmailAdapter, type KeyShopifyAdapter } from "./adapters";
import { buildPauseEmail, buildTrialEmail, buildTrialReminderEmail, buildVipEmail, daysLeftForVip, earnsVip, shouldPause, trialAllowed, trialCode, trialCodeEndsAt, trialReminderDue, trialScreenUrl, trialShopUrl, trialVipWindow, PAUSE_PROOF_VIP_SOURCES, type TrialLinkState } from "./filter";
import { generateInviteToken, inviteExpiry, inviteValidity } from "./invites";
import { keyIsoDay, startOfKeyDay } from "./time";
import { CREDITED, getShipRequests, inviteFromWaitlist, mainLink, memberBottles, n, type KeyMember } from "./service";
import { displayLink } from "./vanity";
import { scentOffered } from "./path";
import { APP_ORIGIN, fixedAppUrl } from "./canonical-host";
import { memberRate } from "./rates";

/** Waitlist statuses for the bot checks (no migration: status is plain text). spam = held for review; archived = the team said spam (hidden, never deleted). */
export const SPAM_STATUS = "spam";
export const ARCHIVED_STATUS = "archived";

export type KeyWaitlistRow = typeof keyWaitlist.$inferSelect;

export interface ApplicationInput {
  email: string;
  name: string | null;
  tiktokHandle: string | null;
  igHandle: string | null;
  /** "Meta ad 1202…" when one of our ads brought them (adSource in filter.ts). */
  source?: string | null;
  /** Their best fragrance post (checked by cleanPostUrl). */
  fragranceUrl?: string | null;
  proofs: { saleUrl: string | null; saleShot: string | null; lastSale: string | null; statsShot: string | null; count: number };
}

/**
 * "already" = this email already has a trial. PRIVACY (David, Dec 8 2026): the trial's code and
 * one-time account link are never shown to whoever typed the email; they are in that person's inbox,
 * and the trial screen opens only from the token link (?done=trial&t=…).
 * "approved" = already approved, not joined yet: their Key is re-sent (see resendToApproved).
 * "joined" = already approved AND already has an account: nothing is sent, they sign in.
 */
export type ApplyOutcome = { kind: "added" | "updated" | "approved" | "joined" | "already" } | { kind: "trial"; token: string } | { kind: "held"; waitlistId: string | null };

/** An approved email that applies again gets its Key re-sent at most once per this window. */
export const AUTO_RESEND_MS = 10 * 60_000;

/** Trial codes made today (Pacific), for the daily cap. */
async function trialsToday(now: Date): Promise<number> {
  const from = startOfKeyDay(keyIsoDay(now));
  const [row] = await db.select({ c: sql<number>`count(*)` }).from(keyWaitlist).where(and(isNotNull(keyWaitlist.trialAt), gte(keyWaitlist.trialAt, from)));
  return n(row?.c);
}

/**
 * The apply form, after the server checked the box and the proofs.
 *  - New email, 0 proofs, under the daily cap → a trial (C): a house link is made at once and the 50% code.
 *  - Otherwise the old rules: new → in line; again → updated and back in line; approved → their Key re-sent
 *    (not joined yet, at most once per 10 minutes) or, if they already joined, told to sign in.
 * A trial that already exists for this email shows the same screen and the same code (never a second code).
 *
 * Bot checks (spam.ts, Dec 10 2026): `hold` = the reasons it looked like a bot. A held NEW application is
 * stored with status "spam" (Back Room → Waitlist → Suspected spam) and gets no code, no email, no alert.
 * A held re-apply changes nothing and sends nothing (no Key re-sent either). Both answer "held", which the
 * page shows as the plain "You're in line" screen. An archived application (the team said spam) is never
 * moved by re-applying; a "spam" one that re-applies clean goes back in line like any re-apply.
 */
export async function submitApplication(v: ApplicationInput, deps: { shopify?: KeyShopifyAdapter; mailer?: KeyEmailAdapter; clerk?: ClerkInviteAdapter; origin: string; now?: Date; hold?: readonly string[]; autoTrial?: boolean }): Promise<ApplyOutcome> {
  const now = deps.now ?? new Date();
  const proofCols = {
    agreedAt: now,
    fragrancePostUrl: v.fragranceUrl ?? null,
    proofSaleUrl: v.proofs.saleUrl,
    proofSaleShot: v.proofs.saleShot,
    proofLastSale: v.proofs.lastSale,
    proofStatsShot: v.proofs.statsShot,
    proofCount: v.proofs.count,
    ...(v.source ? { why: v.source } : {}), // where it came from ("Meta ad 1202…"), shown on the Waitlist row
  };
  const held = Boolean(deps.hold?.length);
  const inserted = await db
    .insert(keyWaitlist)
    .values({ email: v.email, name: v.name, tiktokHandle: v.tiktokHandle, igHandle: v.igHandle, ...proofCols, ...(held ? { status: SPAM_STATUS } : {}) })
    .onConflictDoNothing()
    .returning();
  if (inserted[0] && held) return { kind: "held", waitlistId: inserted[0].id };
  if (held) return { kind: "held", waitlistId: null };
  if (inserted[0]) {
    const row = inserted[0];
    // Dec 14 2026: off by default (KEY_CONFIG.trial.autoStart). Everyone waits for David; "Not now" starts a trial.
    if ((deps.autoTrial ?? KEY_CONFIG.trial.autoStart) && trialAllowed({ proofCount: v.proofs.count, newApplication: true, trialsToday: await trialsToday(now) })) {
      const token = await startTrial(row, { shopify: deps.shopify ?? keyShopify(), mailer: deps.mailer ?? keyEmail(), origin: deps.origin, now });
      if (token) return { kind: "trial", token };
    }
    return { kind: "added" };
  }
  const [row] = await db.select().from(keyWaitlist).where(eq(keyWaitlist.email, v.email)).limit(1);
  if (!row) return { kind: "added" };
  if (row.status === ARCHIVED_STATUS) return { kind: "held", waitlistId: null };
  // An email that already has a trial gets the neutral screen: never another applicant's code or link.
  if (row.status === "trial") return { kind: "already" };
  if (row.status === "invited") return resendToApproved(row, { mailer: deps.mailer ?? keyEmail(), clerk: deps.clerk, origin: deps.origin, now });
  // Applying again: the newest proofs and handle win; back in line for David. Re-applying never starts a trial
  // (an old "declined" row goes back in line; "Not now" in the Back Room is what moves someone into the trial).
  await db
    .update(keyWaitlist)
    .set({ tiktokHandle: v.tiktokHandle ?? row.tiktokHandle, igHandle: v.igHandle ?? row.igHandle, name: v.name ?? row.name, status: "new", ...proofCols })
    .where(and(eq(keyWaitlist.id, row.id), sql`${keyWaitlist.status} not in ('invited', 'trial', 'archived')`));
  return { kind: "updated" };
}

/**
 * An approved email applied again (their old link may be dead, e.g. after a Clerk move).
 *  - Already joined (a link was used, or a member has this email) → "joined": nothing is sent.
 *  - Otherwise re-send through the Back Room "Resend" path (one working link, older ones retired),
 *    at most once per AUTO_RESEND_MS (counted from the newest link made or emailed for this application),
 *    and only while email is live (with email off nothing changes: their current link keeps working).
 * Never throws; the page shows the same neutral words whether or not a send happened.
 */
async function resendToApproved(row: KeyWaitlistRow, deps: { mailer: KeyEmailAdapter; clerk?: ClerkInviteAdapter; origin: string; now: Date }): Promise<ApplyOutcome> {
  try {
    const invites = await db
      .select({ status: keyInvites.status, usedAt: keyInvites.usedAt, createdAt: keyInvites.createdAt, emailedAt: keyInvites.emailedAt })
      .from(keyInvites)
      .where(and(eq(keyInvites.waitlistId, row.id), isNull(keyInvites.inviterId)));
    const [member] = await db.select({ id: keyMembers.id }).from(keyMembers).where(sql`lower(${keyMembers.email}) = ${row.email.trim().toLowerCase()}`).limit(1);
    if (member || invites.some((i) => i.status === "used" || i.usedAt)) return { kind: "joined" };
    if (!deps.mailer.live) return { kind: "approved" };
    const newest = Math.max(0, ...invites.flatMap((i) => [i.createdAt?.getTime() ?? 0, i.emailedAt?.getTime() ?? 0]));
    if (deps.now.getTime() - newest < AUTO_RESEND_MS) return { kind: "approved" };
    // expectedInviteId = the link this row points at now, so two re-applies at once make one link and one email.
    await inviteFromWaitlist(row.id, row.inviteId ?? null, deps.origin, { mailer: deps.mailer, clerk: deps.clerk, now: () => deps.now });
  } catch {
    /* the neutral screen either way */
  }
  return { kind: "approved" };
}

/**
 * Turn a brand-new, all-skipped application into a trial: claim the row
 * (guarded: one winner), make the house link that becomes their account,
 * make the one-time 50% code, and email both. Returns the link's token.
 */
export async function startTrial(row: KeyWaitlistRow, deps: { shopify: KeyShopifyAdapter; mailer: KeyEmailAdapter; origin: string; now: Date; notNow?: boolean }): Promise<string | null> {
  const [claimed] = await db
    .update(keyWaitlist)
    .set({ status: "trial", trialAt: deps.now })
    .where(and(eq(keyWaitlist.id, row.id), eq(keyWaitlist.status, "new"), isNull(keyWaitlist.trialAt)))
    .returning();
  if (!claimed) return null;
  const [invite] = await db
    .insert(keyInvites)
    .values({ inviterId: null, token: generateInviteToken(), expiresAt: inviteExpiry(deps.now, KEY_CONFIG.trial.codeDays), note: `${deps.notNow ? NOT_NOW_TRIAL_NOTE : "trial:"}${row.email}`, waitlistId: row.id, linkKind: "plain" })
    .returning();
  await db.update(keyWaitlist).set({ inviteId: invite.id }).where(eq(keyWaitlist.id, row.id));

  const code = trialCode();
  const endsAt = trialCodeEndsAt(deps.now);
  const made = await deps.shopify.createTrialDiscount({ code, email: row.email, name: row.name, percentOff: KEY_CONFIG.trial.percentOff, amountOffCents: KEY_CONFIG.trial.amountOffCents, startsAt: deps.now, endsAt, collectionId: KEY_CONFIG.trial.bottleCollectionId });
  const ok = made.ok;
  await db
    .update(keyWaitlist)
    .set({ trialCode: ok ? code : null, trialDiscountId: made.ref, trialCodeEndsAt: ok ? endsAt : null, trialCodeNote: made.mock ? "Mock: not made in Shopify." : ok ? (made.tiedToEmail ? null : made.message) : `Shopify said: ${made.message}`.slice(0, 300) })
    .where(eq(keyWaitlist.id, row.id));

  // The email: their code and their account link, so closing the tab loses nothing. Claimed once, like an approval email.
  try {
    const [mine] = await db.update(keyInvites).set({ emailStatus: "sending" }).where(and(eq(keyInvites.id, invite.id), isNull(keyInvites.emailStatus))).returning({ id: keyInvites.id });
    if (mine) {
      const msg = buildTrialEmail({ code: ok ? code : null, shopUrl: ok ? trialShopUrl(code) : null, accountUrl: `${deps.origin.replace(/\/+$/, "")}/key/i/${invite.token}`, trialUrl: trialScreenUrl(deps.origin, invite.token), codeEndsAt: ok ? endsAt : null, intro: deps.notNow ? KEY_CONFIG.apply.trial.notNowLine : null });
      const res = await deps.mailer.send({ to: row.email, ...msg });
      await db.update(keyInvites).set({ emailStatus: res.sent ? "sent" : "failed", emailError: res.sent ? null : res.reason.slice(0, 300), emailedAt: res.sent ? new Date() : null }).where(eq(keyInvites.id, invite.id));
    }
  } catch {
    /* the screen still shows the code and the link */
  }
  return invite.token;
}

/** The invite note of a trial the team started with "Not now" (an applicant's own trial is "trial:<email>"). */
export const NOT_NOW_TRIAL_NOTE = "trial-notnow:";

export type NotNowResult =
  | { kind: "trial"; email: string; emailed: boolean; emailError: string | null }
  | { kind: "already_trial" | "joined" | "not_new" | "not_found"; email: string | null };

/**
 * Back Room Waitlist → "Not now" (David, Dec 9 2026): the applicant is moved into the SAME trial an
 * applicant gets by skipping every proof (startTrial: the one-use $39 code, the trial link, status
 * "trial", the trial email), with one kind opening line in the email (KEY_CONFIG.apply.trial.notNowLine).
 *  - Only a row still in line ("new"). Already a trial, approved, or no such row: nothing happens.
 *  - Already joined (a member has this email, or one of its links was used): nothing happens.
 *  - Double tap: startTrial's claim is one guarded UPDATE (status new → trial), so only one tap
 *    makes a code, a link and an email; the other gets "already_trial".
 * The owner's tap is not held back by the daily trial cap (trial.maxPerDay), but the code it makes
 * counts toward that day's cap, like every trial code.
 */
export async function trialFromWaitlist(waitlistId: string, deps: { shopify?: KeyShopifyAdapter; mailer?: KeyEmailAdapter; origin: string; now?: Date; notNow?: boolean }): Promise<NotNowResult> {
  const now = deps.now ?? new Date();
  const [row] = await db.select().from(keyWaitlist).where(eq(keyWaitlist.id, waitlistId)).limit(1);
  if (!row) return { kind: "not_found", email: null };
  if (row.status === "trial") return { kind: "already_trial", email: row.email };
  const usedLink = await db
    .select({ id: keyInvites.id })
    .from(keyInvites)
    // House links only: a member's Key tied to this row was "used" by the request itself (invite-request-service.ts).
    .where(and(eq(keyInvites.waitlistId, row.id), isNull(keyInvites.inviterId), or(eq(keyInvites.status, "used"), isNotNull(keyInvites.usedAt))))
    .limit(1);
  const [member] = await db.select({ id: keyMembers.id }).from(keyMembers).where(sql`lower(${keyMembers.email}) = ${row.email.trim().toLowerCase()}`).limit(1);
  if (member || usedLink.length) return { kind: "joined", email: row.email };
  if (row.status !== "new") return { kind: "not_new", email: row.email };
  // notNow false = the applicant's own trial, as if they had passed the bot checks ("Not spam → trial").
  const token = await startTrial(row, { shopify: deps.shopify ?? keyShopify(), mailer: deps.mailer ?? keyEmail(), origin: deps.origin, now, notNow: deps.notNow ?? true });
  if (!token) return { kind: "already_trial", email: row.email };
  const [invite] = await db.select({ emailStatus: keyInvites.emailStatus, emailError: keyInvites.emailError }).from(keyInvites).where(eq(keyInvites.token, token)).limit(1);
  return { kind: "trial", email: row.email, emailed: invite?.emailStatus === "sent", emailError: invite?.emailStatus === "sent" ? null : (invite?.emailError ?? null) };
}

export type TrialScreenData = { code: string | null; codeEndsAt: Date | null; token: string };

/**
 * A trial link's token: the state of its link (see trialLinkView in filter.ts) and, only while
 * the link still works, what the trial screen shows. A token that is not a trial's = not_found.
 */
export async function trialLinkByToken(token: string, now: Date = new Date()): Promise<{ state: TrialLinkState; trial: TrialScreenData | null }> {
  const [row] = await db
    .select({ invite: keyInvites, w: keyWaitlist })
    .from(keyInvites)
    .innerJoin(keyWaitlist, eq(keyInvites.waitlistId, keyWaitlist.id))
    .where(and(eq(keyInvites.token, token), isNull(keyInvites.inviterId)))
    .limit(1);
  if (!row || row.w.status !== "trial") return { state: "not_found", trial: null };
  const state = inviteValidity(row.invite, now);
  return { state, trial: state === "ok" ? { code: row.w.trialCode, codeEndsAt: row.w.trialCodeEndsAt, token } : null };
}

/** The trial screen: what a trial link's token shows (only while the link still works). */
export async function trialByToken(token: string): Promise<TrialScreenData | null> {
  return (await trialLinkByToken(token)).trial;
}

/* ================================================================ VIP List */

/** Where emailed links point: KEY_APP_URL, else the app's one public address (jobs and webhooks have no request). */
function emailOrigin(): string {
  return (fixedAppUrl() ?? APP_ORIGIN).replace(/\/+$/, "");
}

/** Their link (laurelbathhouse.com/word) and main code, for an email. */
async function linkAndCodeOf(m: KeyMember): Promise<{ link: string | null; code: string | null }> {
  const main = await mainLink(m).catch(() => null);
  return { link: m.vanity ? displayLink(m.vanity) : null, code: main?.code ?? null };
}

/**
 * "You made it" / "You're on the VIP List": the one email sent when a member joins the VIP List.
 * Only called by the update that flipped vip false → true, so it goes once per join. Never throws.
 */
export async function sendVipEmail(memberId: string, why: "first_sale" | "team", mailer: KeyEmailAdapter = keyEmail()): Promise<boolean> {
  try {
    const [m] = await db.select().from(keyMembers).where(eq(keyMembers.id, memberId)).limit(1);
    if (!m?.email || !m.vip) return false;
    const origin = emailOrigin();
    const ship = await getShipRequests(m.id);
    const picked = Boolean(ship.scent && ship.scent.status !== "cancelled");
    const { link, code } = await linkAndCodeOf(m);
    const msg = buildVipEmail({ why, name: m.name, link, code, scentUrl: !picked && scentOffered(m) ? `${origin}/key/card?open=c-scent#c-scent` : null, homeUrl: `${origin}/key`, linkRate: memberRate(m, "shopify") });
    const res = await mailer.send({ to: m.email, ...msg });
    return res.sent;
  } catch {
    return false; // Home's banner still tells them
  }
}

/**
 * A trial member with a credited sale inside their 30 days (the window in trialVipWindow: a fresh
 * 30 days after an un-pause) joins the VIP List. One guarded UPDATE (vip = false → true), so it
 * happens once, and only its winner sends the "You made it" email. A member the team took off the
 * VIP List stays off it (only the team puts them back).
 * Called after a credited sale and by the daily job; safe to call anytime.
 */
export async function promoteTrialIfEarned(memberId: string, now: Date = new Date(), mailer?: KeyEmailAdapter): Promise<boolean> {
  const [m] = await db.select().from(keyMembers).where(eq(keyMembers.id, memberId)).limit(1);
  if (!m || m.vip || !m.trialStartedAt || m.vipSource === "team_removed") return false;
  const w = trialVipWindow(m);
  if (!w) return false;
  const bottles = await memberBottles(memberId, w.from, w.to);
  if (!earnsVip({ vip: m.vip, trialStartedAt: m.trialStartedAt, bottlesInWindow: bottles })) return false;
  const [won] = await db
    .update(keyMembers)
    .set({ vip: true, vipSource: "first_sale", vipChangedAt: now, keysAvailable: sql`greatest(${keyMembers.keysAvailable}, ${KEY_CONFIG.invites.keysPerMember})` })
    .where(and(eq(keyMembers.id, memberId), eq(keyMembers.vip, false), sql`${keyMembers.vipSource} is distinct from 'team_removed'`))
    .returning({ id: keyMembers.id });
  if (!won) return false;
  await sendVipEmail(memberId, "first_sale", mailer ?? keyEmail());
  return true;
}

/**
 * Back Room: Add to VIP / Remove from VIP. Added by hand gets the same Keys as
 * joining with a first sale (a trial member has 0 until the VIP List); removing
 * does not take Keys back. Adding someone who was not on it sends the
 * "You're on the VIP List" email once (a second tap changes nothing and sends nothing).
 */
export async function setVip(memberId: string, vip: boolean, now: Date = new Date(), mailer?: KeyEmailAdapter): Promise<boolean> {
  const [before] = await db.select({ vip: keyMembers.vip }).from(keyMembers).where(eq(keyMembers.id, memberId)).limit(1);
  if (!before) return false;
  if (vip && !before.vip) {
    // The guarded flip: only the request that turned it on sends the email.
    const [won] = await db
      .update(keyMembers)
      .set({ vip: true, vipSource: "team", vipChangedAt: now, keysAvailable: sql`greatest(${keyMembers.keysAvailable}, ${KEY_CONFIG.invites.keysPerMember})` })
      .where(and(eq(keyMembers.id, memberId), eq(keyMembers.vip, false)))
      .returning({ id: keyMembers.id });
    if (won) await sendVipEmail(memberId, "team", mailer ?? keyEmail());
    return true;
  }
  if (vip) return true; // already on it: nothing changes
  await db.update(keyMembers).set({ vip: false, vipSource: "team_removed", vipChangedAt: now }).where(eq(keyMembers.id, memberId));
  return true;
}

/* ======================================================= use it or lose it */

/** Marker (in verified, no new column): paused before they finished onboarding, so an un-pause puts them back there. */
const PAUSED_IN_ONBOARDING = "pausedInOnboarding";
const markPausedInOnboarding = sql`coalesce(${keyMembers.verified}, '{}'::jsonb) || jsonb_build_object(${PAUSED_IN_ONBOARDING}::text, true)`;

/**
 * Back Room status change. Paused by hand records why; back to active from
 * paused is an un-pause (see unpauseMember: a fresh 30 days).
 */
export async function changeMemberStatus(memberId: string, status: "active" | "paused" | "removed", now: Date = new Date()): Promise<void> {
  const [m] = await db.select({ status: keyMembers.status }).from(keyMembers).where(eq(keyMembers.id, memberId)).limit(1);
  if (!m) return;
  if (status === "paused" && m.status !== "paused") {
    await db
      .update(keyMembers)
      .set({ status, pausedAt: now, pauseReason: "team", ...(m.status === "onboarding" ? { verified: markPausedInOnboarding } : {}) })
      .where(eq(keyMembers.id, memberId));
  } else if (status === "active" && m.status === "paused") {
    await unpauseMember(memberId, now);
  } else {
    await db.update(keyMembers).set({ status }).where(eq(keyMembers.id, memberId));
  }
}

/**
 * The un-pause (the team's Un-pause, or approving a sale held while paused). One guarded UPDATE
 * (status paused → back), so two at once do it once. It gives a fresh 30 days: the trial clock
 * restarts (unpausedAt; see trialClockStart), and both one-time emails are re-armed for the new
 * window: the day-20 reminder (verified.trialReminderAt) and the pause email (pauseEmailedAt).
 * A member paused before finishing onboarding goes back to onboarding. True = this call un-paused them.
 */
export async function unpauseMember(memberId: string, now: Date = new Date()): Promise<boolean> {
  const [won] = await db
    .update(keyMembers)
    .set({
      status: sql`case when coalesce(${keyMembers.verified}, '{}'::jsonb) ? ${PAUSED_IN_ONBOARDING}::text then 'onboarding' else 'active' end`,
      unpausedAt: now,
      pauseEmailedAt: null,
      verified: sql`coalesce(${keyMembers.verified}, '{}'::jsonb) - 'trialReminderAt' - ${PAUSED_IN_ONBOARDING}::text`,
    })
    .where(and(eq(keyMembers.id, memberId), eq(keyMembers.status, "paused")))
    .returning({ id: keyMembers.id });
  return Boolean(won);
}

/** Not on the VIP List by a first sale or the team (those are never paused; a VIP by the column default is). */
const notEarnedOrGivenVip = sql`not (${keyMembers.vip} and coalesce(${keyMembers.vipSource}, '') in (${sql.join(PAUSE_PROOF_VIP_SOURCES.map((v) => sql`${v}`), sql`, `)}))`;

/**
 * The daily job. Puts trial members with a sale in their window on the VIP List, sends the
 * day-20 reminder, then pauses every member whose clock runs (active, or a trial member who
 * claimed their Key but never finished onboarding) and whose 30 days are over with no credited
 * Bottle Sold, and emails them once. Members who earned (first sale) or were given (team) the VIP
 * List are never paused by it; a VIP by the column default is. Idempotent: the pause is a guarded
 * UPDATE (that status → paused, still not an earned/given VIP) and only its winner sends the email.
 */
export async function runUseItOrLoseIt(now: Date = new Date(), mailer: KeyEmailAdapter = keyEmail()): Promise<{ checked: number; paused: string[]; emailed: number; promoted: string[]; reminded: string[] }> {
  const out = { checked: 0, paused: [] as string[], emailed: 0, promoted: [] as string[], reminded: [] as string[] };
  // VIP first: a trial member who sold in time is never paused for it.
  const trials = await db.select({ id: keyMembers.id }).from(keyMembers).where(and(eq(keyMembers.vip, false), isNotNull(keyMembers.trialStartedAt)));
  for (const t of trials) if (await promoteTrialIfEarned(t.id, now, mailer)) out.promoted.push(t.id);
  // Day 20 of a trial with no sale yet: one reminder (before any pause, so it is never sent to a paused member).
  out.reminded = await sendTrialReminders(now, mailer);
  if (!KEY_CONFIG.useItOrLoseIt.enabled) return out;

  const active = await db
    .select()
    .from(keyMembers)
    .where(and(notEarnedOrGivenVip, or(eq(keyMembers.status, "active"), and(eq(keyMembers.status, "onboarding"), isNotNull(keyMembers.trialStartedAt)))));
  const sold = new Map(
    (
      await db
        .select({ memberId: keyAttributedOrders.memberId, b: sql<number>`coalesce(sum(${keyAttributedOrders.bottles}), 0)` })
        .from(keyAttributedOrders)
        .where(CREDITED)
        .groupBy(keyAttributedOrders.memberId)
    ).map((r) => [r.memberId, n(r.b)]),
  );
  for (const m of active) {
    out.checked++;
    if (!shouldPause(m, sold.get(m.id) ?? 0, now)) continue;
    const [won] = await db
      .update(keyMembers)
      .set({ status: "paused", pausedAt: now, pauseReason: "no_sale_30d", ...(m.status === "onboarding" ? { verified: markPausedInOnboarding } : {}) })
      .where(and(eq(keyMembers.id, m.id), eq(keyMembers.status, m.status), notEarnedOrGivenVip))
      .returning({ id: keyMembers.id, email: keyMembers.email, name: keyMembers.name });
    if (!won) continue;
    out.paused.push(won.id);
    if (!won.email) continue;
    try {
      const [mine] = await db.update(keyMembers).set({ pauseEmailedAt: now }).where(and(eq(keyMembers.id, won.id), isNull(keyMembers.pauseEmailedAt))).returning({ id: keyMembers.id });
      if (!mine) continue;
      const res = await mailer.send({ to: won.email, ...buildPauseEmail({ name: won.name }) });
      // pause_emailed_at stays only when it really went out (email off: the Home note still tells them).
      if (res.sent) out.emailed++;
      else await db.update(keyMembers).set({ pauseEmailedAt: null }).where(eq(keyMembers.id, won.id));
    } catch {
      /* the Home note still tells them */
    }
  }
  return out;
}

/**
 * The day-20 reminder ("10 days left to make your first sale"), at most once per 30 days (an
 * un-pause clears the marker, so a fresh 30 days gets its own). Onboarding or not. The
 * marker is verified.trialReminderAt, set by one guarded UPDATE before sending (two runs at once
 * cannot both send) and taken back when the email did not go out, so a later run can try again.
 */
export async function sendTrialReminders(now: Date = new Date(), mailer: KeyEmailAdapter = keyEmail()): Promise<string[]> {
  const sent: string[] = [];
  const trials = await db
    .select()
    .from(keyMembers)
    .where(and(eq(keyMembers.vip, false), isNotNull(keyMembers.trialStartedAt), sql`not (${keyMembers.verified} ? 'trialReminderAt')`));
  for (const m of trials) {
    try {
      const w = trialVipWindow(m);
      if (!m.email || !w) continue;
      const bottles = await memberBottles(m.id, w.from, w.to);
      if (!trialReminderDue({ vip: m.vip, status: m.status, trialStartedAt: m.trialStartedAt, unpausedAt: m.unpausedAt, sentAt: (m.verified as Record<string, unknown> | null)?.trialReminderAt }, bottles, now)) continue;
      const [mine] = await db
        .update(keyMembers)
        .set({ verified: sql`coalesce(${keyMembers.verified}, '{}'::jsonb) || jsonb_build_object('trialReminderAt', ${now.toISOString()}::text)` })
        .where(and(eq(keyMembers.id, m.id), sql`not (coalesce(${keyMembers.verified}, '{}'::jsonb) ? 'trialReminderAt')`))
        .returning({ id: keyMembers.id });
      if (!mine) continue;
      const { link, code } = await linkAndCodeOf(m);
      const res = await mailer.send({ to: m.email, ...buildTrialReminderEmail({ daysLeft: daysLeftForVip(m, now), name: m.name, link, code, homeUrl: `${emailOrigin()}/key` }) }).catch(() => ({ sent: false }));
      if (res.sent) sent.push(m.id);
      else await db.update(keyMembers).set({ verified: sql`${keyMembers.verified} - 'trialReminderAt'` }).where(eq(keyMembers.id, m.id));
    } catch {
      /* one member's trouble never stops the run */
    }
  }
  return sent;
}

export type { KeyMember };
