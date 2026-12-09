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
import { and, eq, gte, isNotNull, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { keyAttributedOrders, keyInvites, keyMembers, keyWaitlist } from "@/db/schema";
import { KEY_CONFIG } from "./config";
import { keyEmail, keyShopify, type KeyEmailAdapter, type KeyShopifyAdapter } from "./adapters";
import { buildPauseEmail, buildTrialEmail, earnsVip, shouldPause, trialAllowed, trialCode, trialCodeEndsAt, trialShopUrl, vipWindow } from "./filter";
import { generateInviteToken, inviteExpiry, inviteValidity } from "./invites";
import { keyIsoDay, startOfKeyDay } from "./time";
import { CREDITED, memberBottles, n, type KeyMember } from "./service";

export type KeyWaitlistRow = typeof keyWaitlist.$inferSelect;

export interface ApplicationInput {
  email: string;
  name: string | null;
  tiktokHandle: string | null;
  igHandle: string | null;
  proofs: { saleUrl: string | null; saleShot: string | null; lastSale: string | null; statsShot: string | null; count: number };
}

export type ApplyOutcome = { kind: "added" | "updated" | "approved" } | { kind: "trial"; token: string };

/** Trial codes made today (Pacific), for the daily cap. */
async function trialsToday(now: Date): Promise<number> {
  const from = startOfKeyDay(keyIsoDay(now));
  const [row] = await db.select({ c: sql<number>`count(*)` }).from(keyWaitlist).where(and(isNotNull(keyWaitlist.trialAt), gte(keyWaitlist.trialAt, from)));
  return n(row?.c);
}

/**
 * The apply form, after the server checked the box and the proofs.
 *  - New email, 0 proofs, under the daily cap → a trial (C): a house link is made at once and the 50% code.
 *  - Otherwise the old rules: new → in line; again → updated and back in line; approved → told to look for the Key.
 * A trial that already exists for this email shows the same screen and the same code (never a second code).
 */
export async function submitApplication(v: ApplicationInput, deps: { shopify?: KeyShopifyAdapter; mailer?: KeyEmailAdapter; origin: string; now?: Date }): Promise<ApplyOutcome> {
  const now = deps.now ?? new Date();
  const proofCols = {
    agreedAt: now,
    proofSaleUrl: v.proofs.saleUrl,
    proofSaleShot: v.proofs.saleShot,
    proofLastSale: v.proofs.lastSale,
    proofStatsShot: v.proofs.statsShot,
    proofCount: v.proofs.count,
  };
  const inserted = await db
    .insert(keyWaitlist)
    .values({ email: v.email, name: v.name, tiktokHandle: v.tiktokHandle, igHandle: v.igHandle, ...proofCols })
    .onConflictDoNothing()
    .returning();
  if (inserted[0]) {
    const row = inserted[0];
    if (trialAllowed({ proofCount: v.proofs.count, newApplication: true, trialsToday: await trialsToday(now) })) {
      const token = await startTrial(row, { shopify: deps.shopify ?? keyShopify(), mailer: deps.mailer ?? keyEmail(), origin: deps.origin, now });
      if (token) return { kind: "trial", token };
    }
    return { kind: "added" };
  }
  const [row] = await db.select().from(keyWaitlist).where(eq(keyWaitlist.email, v.email)).limit(1);
  if (!row) return { kind: "added" };
  if (row.status === "trial") {
    const token = await trialToken(row);
    return token ? { kind: "trial", token } : { kind: "approved" };
  }
  if (row.status === "invited") return { kind: "approved" };
  // Applying again: the newest proofs and handle win; back in line for David (a "Not now" never turns into a trial).
  await db
    .update(keyWaitlist)
    .set({ tiktokHandle: v.tiktokHandle ?? row.tiktokHandle, igHandle: v.igHandle ?? row.igHandle, name: v.name ?? row.name, status: "new", ...proofCols })
    .where(and(eq(keyWaitlist.id, row.id), sql`${keyWaitlist.status} not in ('invited', 'trial')`));
  return { kind: "updated" };
}

/** The open house link of a trial application (null once it was used or replaced). */
async function trialToken(row: KeyWaitlistRow): Promise<string | null> {
  if (!row.inviteId) return null;
  const [inv] = await db.select().from(keyInvites).where(eq(keyInvites.id, row.inviteId)).limit(1);
  return inv && inviteValidity(inv) === "ok" ? inv.token : null;
}

/**
 * Turn a brand-new, all-skipped application into a trial: claim the row
 * (guarded: one winner), make the house link that becomes their account,
 * make the one-time 50% code, and email both. Returns the link's token.
 */
export async function startTrial(row: KeyWaitlistRow, deps: { shopify: KeyShopifyAdapter; mailer: KeyEmailAdapter; origin: string; now: Date }): Promise<string | null> {
  const [claimed] = await db
    .update(keyWaitlist)
    .set({ status: "trial", trialAt: deps.now })
    .where(and(eq(keyWaitlist.id, row.id), eq(keyWaitlist.status, "new"), isNull(keyWaitlist.trialAt)))
    .returning();
  if (!claimed) return null;
  const [invite] = await db
    .insert(keyInvites)
    .values({ inviterId: null, token: generateInviteToken(), expiresAt: inviteExpiry(deps.now, KEY_CONFIG.trial.codeDays), note: `trial:${row.email}`, waitlistId: row.id, linkKind: "plain" })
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
      const msg = buildTrialEmail({ code: ok ? code : null, shopUrl: ok ? trialShopUrl(code) : null, accountUrl: `${deps.origin.replace(/\/+$/, "")}/key/i/${invite.token}`, codeEndsAt: ok ? endsAt : null });
      const res = await deps.mailer.send({ to: row.email, ...msg });
      await db.update(keyInvites).set({ emailStatus: res.sent ? "sent" : "failed", emailError: res.sent ? null : res.reason.slice(0, 300), emailedAt: res.sent ? new Date() : null }).where(eq(keyInvites.id, invite.id));
    }
  } catch {
    /* the screen still shows the code and the link */
  }
  return invite.token;
}

/** The trial screen: what a trial link's token shows (only while the link still works). */
export async function trialByToken(token: string): Promise<{ code: string | null; codeEndsAt: Date | null; token: string } | null> {
  const [row] = await db
    .select({ invite: keyInvites, w: keyWaitlist })
    .from(keyInvites)
    .innerJoin(keyWaitlist, eq(keyInvites.waitlistId, keyWaitlist.id))
    .where(and(eq(keyInvites.token, token), isNull(keyInvites.inviterId)))
    .limit(1);
  if (!row || row.w.status !== "trial" || inviteValidity(row.invite) !== "ok") return null;
  return { code: row.w.trialCode, codeEndsAt: row.w.trialCodeEndsAt, token };
}

/* ================================================================ VIP List */

/**
 * A trial member with a credited sale inside their 30 days joins the VIP
 * List. One guarded UPDATE (vip = false → true), so it happens once.
 * Called after a credited sale and by the daily job; safe to call anytime.
 */
export async function promoteTrialIfEarned(memberId: string, now: Date = new Date()): Promise<boolean> {
  const [m] = await db.select().from(keyMembers).where(eq(keyMembers.id, memberId)).limit(1);
  if (!m || m.vip || !m.trialStartedAt) return false;
  const w = vipWindow(m.trialStartedAt);
  const bottles = await memberBottles(memberId, w.from, w.to);
  if (!earnsVip({ vip: m.vip, trialStartedAt: m.trialStartedAt, bottlesInWindow: bottles })) return false;
  const [won] = await db
    .update(keyMembers)
    .set({ vip: true, vipSource: "first_sale", vipChangedAt: now, keysAvailable: sql`greatest(${keyMembers.keysAvailable}, ${KEY_CONFIG.invites.keysPerMember})` })
    .where(and(eq(keyMembers.id, memberId), eq(keyMembers.vip, false)))
    .returning({ id: keyMembers.id });
  return Boolean(won);
}

/**
 * Back Room: Add to VIP / Remove from VIP. Added by hand gets the same Keys as
 * joining with a first sale (a trial member has 0 until the VIP List); removing
 * does not take Keys back.
 */
export async function setVip(memberId: string, vip: boolean, now: Date = new Date()): Promise<boolean> {
  const rows = await db
    .update(keyMembers)
    .set({ vip, vipSource: vip ? "team" : "team_removed", vipChangedAt: now, ...(vip ? { keysAvailable: sql`greatest(${keyMembers.keysAvailable}, ${KEY_CONFIG.invites.keysPerMember})` } : {}) })
    .where(eq(keyMembers.id, memberId))
    .returning({ id: keyMembers.id });
  return rows.length > 0;
}

/* ======================================================= use it or lose it */

/**
 * Back Room status change. Paused by hand records why; back to active
 * records the un-pause, which gives a fresh 30 days.
 */
export async function changeMemberStatus(memberId: string, status: "active" | "paused" | "removed", now: Date = new Date()): Promise<void> {
  const [m] = await db.select({ status: keyMembers.status }).from(keyMembers).where(eq(keyMembers.id, memberId)).limit(1);
  if (!m) return;
  if (status === "paused" && m.status !== "paused") {
    await db.update(keyMembers).set({ status, pausedAt: now, pauseReason: "team" }).where(eq(keyMembers.id, memberId));
  } else if (status === "active" && m.status === "paused") {
    await db.update(keyMembers).set({ status, unpausedAt: now }).where(eq(keyMembers.id, memberId));
  } else {
    await db.update(keyMembers).set({ status }).where(eq(keyMembers.id, memberId));
  }
}

/**
 * The daily job. Pauses every active member whose 30 days are over with no
 * credited Bottle Sold, emails them once, and puts trial members with a sale
 * in their window on the VIP List. Idempotent: the pause is a guarded UPDATE
 * (status active → paused) and only its winner sends the email.
 */
export async function runUseItOrLoseIt(now: Date = new Date(), mailer: KeyEmailAdapter = keyEmail()): Promise<{ checked: number; paused: string[]; emailed: number; promoted: string[] }> {
  const out = { checked: 0, paused: [] as string[], emailed: 0, promoted: [] as string[] };
  // VIP first: a trial member who sold in time is never paused for it.
  const trials = await db.select({ id: keyMembers.id }).from(keyMembers).where(and(eq(keyMembers.vip, false), isNotNull(keyMembers.trialStartedAt)));
  for (const t of trials) if (await promoteTrialIfEarned(t.id, now)) out.promoted.push(t.id);
  if (!KEY_CONFIG.useItOrLoseIt.enabled) return out;

  const active = await db.select().from(keyMembers).where(eq(keyMembers.status, "active"));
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
      .set({ status: "paused", pausedAt: now, pauseReason: "no_sale_30d" })
      .where(and(eq(keyMembers.id, m.id), eq(keyMembers.status, "active")))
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

export type { KeyMember };
