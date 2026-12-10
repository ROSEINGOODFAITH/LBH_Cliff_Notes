/**
 * The Key — invite bonus (server only). Rules live in invite-bonus.ts.
 *
 * Bonuses are found by `syncInviteBonuses`: when David opens the queue, when an
 * inviter opens Share Key, right after an invited creator's sale is credited
 * (inviteBonusAfterSale) and in the daily job (Dec 9 2026). It is safe to run any
 * number of times; a NEW bonus emails the inviter and David once (notifyNewInviteBonus).
 *
 * Race safety (Neon HTTP has no interactive transactions, so each step is one
 * guarded statement):
 *  - finding a bonus is INSERT … ON CONFLICT DO NOTHING against the partial
 *    unique index (one pending / approved / declined row per invited creator);
 *  - a decision is UPDATE … WHERE status = 'pending' RETURNING;
 *  - the payout row is INSERT … ON CONFLICT DO NOTHING on the payouts table's
 *    unique (member, kind, period = invited creator): one per pair, so
 *    approving twice cannot pay twice.
 * Nothing here pays. The cash goes out with the payout batch David signs off.
 */
import { and, desc, eq, inArray, isNotNull, isNull, ne, sql } from "drizzle-orm";
import { db } from "@/db";
import { keyAttributedOrders, keyInviteBonuses, keyMembers, keyPayouts, keyReceipts } from "@/db/schema";
import { KEY_CONFIG } from "./config";
import { INVITE_BONUS_KIND, buildInviteBonusAdminEmail, bottlesStillCounting, firstQualifyingSale, inviteBonusLabel, inviteBonusPayout, inviteBonusWindow, newCustomerFromLookup, saleStillCounts, selfDealingSignals, type InviteSaleRow, type Person } from "./invite-bonus";
import { keyEmail, keyShopify, type KeyEmailAdapter, type KeyShopifyAdapter } from "./adapters";
import { handleOf, n } from "./service";
import { buildInviteEarnedEmail } from "./filter";
import { applyAlertGateNow } from "./apply-alert";
import { APP_ORIGIN, fixedAppUrl } from "./canonical-host";

export type KeyInviteBonus = typeof keyInviteBonuses.$inferSelect;

const SALE_COLS = { id: keyAttributedOrders.id, memberId: keyAttributedOrders.memberId, source: keyAttributedOrders.source, status: keyAttributedOrders.status, bottles: keyAttributedOrders.bottles, orderedAt: keyAttributedOrders.orderedAt, shopifyOrderId: keyAttributedOrders.shopifyOrderId, newCustomer: keyAttributedOrders.newCustomer };

/** At most this many Shopify lookups each time the Back Room queue opens (the rest wait for the next time). */
const LOOKUPS_PER_SYNC = 10;

/**
 * Shopify sales whose buyer is not known yet as new or repeat (the webhook did
 * not say and Shopify could not be asked then, or the sale is older than the
 * rule): ask Shopify now, read only, and keep the answer on the sale. Only
 * credited Shopify sales on or after the offer's start, of invited creators
 * who have no bonus yet. Mock mode asks nothing (the answer stays unknown).
 */
async function fillNewCustomer(rows: InviteSaleRow[], shopify: Pick<KeyShopifyAdapter, "live" | "orderCustomerHistory">): Promise<void> {
  if (!shopify.live) return;
  const start = inviteBonusWindow().start.getTime();
  const todo = rows.filter((r) => r.source === "shopify" && r.status === "credited" && r.newCustomer == null && r.shopifyOrderId && r.orderedAt.getTime() >= start).slice(0, LOOKUPS_PER_SYNC);
  for (const r of todo) {
    const h = await shopify.orderCustomerHistory(r.shopifyOrderId!).catch(() => null);
    const known = h?.ok ? newCustomerFromLookup({ orderId: r.shopifyOrderId!, firstOrderId: h.firstOrderId, numberOfOrders: h.numberOfOrders, hasCustomer: h.hasCustomer }) : null;
    if (known === null) continue;
    await db.update(keyAttributedOrders).set({ newCustomer: known }).where(and(eq(keyAttributedOrders.id, r.id), isNull(keyAttributedOrders.newCustomer)));
    r.newCustomer = known;
  }
}

async function ledgerFor(memberIds: string[]): Promise<Map<string, InviteSaleRow[]>> {
  const out = new Map<string, InviteSaleRow[]>();
  if (!memberIds.length) return out;
  const rows = await db.select(SALE_COLS).from(keyAttributedOrders).where(inArray(keyAttributedOrders.memberId, memberIds));
  for (const r of rows) {
    const list = out.get(r.memberId) ?? [];
    list.push(r);
    out.set(r.memberId, list);
  }
  return out;
}

/**
 * Find invite bonuses that are due, and drop pending ones whose sale stopped
 * counting. Pass `inviterId` to look at one creator's invites only.
 *  1. A pending bonus whose sale was refunded (or un-credited) is voided.
 *  2. An invited creator with no bonus row yet, whose first qualifying sale
 *     (a sale to a brand-new customer, see firstQualifyingSale) has passed its
 *     check, gets one pending row for their inviter. House invites have no
 *     inviter and get nothing.
 * With the offer switched off no new rows are created. When the whole queue
 * is synced (the Back Room, no `inviterId`), Shopify sales whose buyer is not
 * known yet as new or repeat are looked up first (read only, a few at a time).
 */
export async function syncInviteBonuses(now = new Date(), inviterId?: string, shopify: Pick<KeyShopifyAdapter, "live" | "orderCustomerHistory"> = keyShopify(), notify: Partial<InviteBonusNotifyDeps> = {}): Promise<{ created: number; voided: number }> {
  const invited = await db
    .select({ id: keyMembers.id, invitedById: keyMembers.invitedById, status: keyMembers.status })
    .from(keyMembers)
    .where(inviterId ? eq(keyMembers.invitedById, inviterId) : isNotNull(keyMembers.invitedById));
  const live = invited.filter((m) => m.invitedById && m.status !== "removed");
  if (!live.length) return { created: 0, voided: 0 };
  const ids = live.map((m) => m.id);
  const [existing, ledger] = await Promise.all([db.select().from(keyInviteBonuses).where(and(inArray(keyInviteBonuses.invitedId, ids), ne(keyInviteBonuses.status, "void"))), ledgerFor(ids)]);
  const byInvited = new Map(existing.map((b) => [b.invitedId, b]));
  let created = 0;
  let voided = 0;
  for (const m of live) {
    const rows = ledger.get(m.id) ?? [];
    let row = byInvited.get(m.id) ?? null;
    if (row?.status === "pending" && !saleStillCounts(row.saleId, rows)) {
      const gone = await db
        .update(keyInviteBonuses)
        .set({ status: "void", note: "The sale was refunded before the bonus was approved.", reviewedAt: now })
        .where(and(eq(keyInviteBonuses.id, row.id), eq(keyInviteBonuses.status, "pending")))
        .returning({ id: keyInviteBonuses.id });
      voided += gone.length;
      row = null;
    }
    if (row || !KEY_CONFIG.inviteBonus.enabled) continue;
    if (!inviterId) await fillNewCustomer(rows, shopify);
    const sale = firstQualifyingSale(rows, now);
    if (!sale) continue;
    const made = await db
      .insert(keyInviteBonuses)
      .values({ inviterId: m.invitedById!, invitedId: m.id, saleId: sale.id, bonusCents: KEY_CONFIG.inviteBonus.bonusCents })
      .onConflictDoNothing()
      .returning({ id: keyInviteBonuses.id });
    created += made.length;
    // Only the call whose INSERT made the row gets it back: the two emails go out once per bonus.
    if (made[0]) await notifyNewInviteBonus({ inviterId: m.invitedById!, invitedId: m.id, bonusCents: KEY_CONFIG.inviteBonus.bonusCents }, notify);
  }
  return { created, voided };
}

/* ------------------------------------------------- "You earned $50" emails */

export interface InviteBonusNotifyDeps {
  mailer: KeyEmailAdapter;
  /** David's address(es): the apply alert's (KEY_APPLY_ALERT_EMAIL, else KEY_CONFIG.applyAlert.to); [] when that alert is off. */
  adminTo: () => string[];
  /** The app's public address for the buttons. */
  origin: string;
}

function notifyDefaults(d: Partial<InviteBonusNotifyDeps>): InviteBonusNotifyDeps {
  return {
    mailer: d.mailer ?? keyEmail(),
    adminTo:
      d.adminTo ??
      (() => {
        const g = applyAlertGateNow();
        return g.ok ? g.to : [];
      }),
    origin: (d.origin ?? fixedAppUrl() ?? APP_ORIGIN).replace(/\/+$/, ""),
  };
}

/**
 * A NEW pending bonus was just found (David, Dec 9 2026): (1) "You earned $50" to the inviter,
 * (2) "Invite bonus to approve" to David. Called only by the one INSERT that made the row, so each
 * goes out once. Never throws: a failed send is logged (no address) and nothing else changes.
 */
export async function notifyNewInviteBonus(b: { inviterId: string; invitedId: string; bonusCents: number }, deps: Partial<InviteBonusNotifyDeps> = {}): Promise<{ inviter: boolean; admin: boolean }> {
  const out = { inviter: false, admin: false };
  try {
    const d = notifyDefaults(deps);
    const people = await db.select({ id: keyMembers.id, email: keyMembers.email, tiktokHandle: keyMembers.tiktokHandle, igHandle: keyMembers.igHandle, vanity: keyMembers.vanity, memberNo: keyMembers.memberNo }).from(keyMembers).where(inArray(keyMembers.id, [b.inviterId, b.invitedId]));
    const inviter = people.find((p) => p.id === b.inviterId);
    const invited = people.find((p) => p.id === b.invitedId);
    const amount = inviteBonusLabel(b.bonusCents);
    const invitedHandle = invited ? handleOf(invited) : "Your invited creator";
    if (inviter?.email) {
      try {
        const msg = buildInviteEarnedEmail({ amount, invited: invitedHandle, shareUrl: `${d.origin}/key/share` });
        out.inviter = (await d.mailer.send({ to: inviter.email, ...msg })).sent;
      } catch {
        /* logged below */
      }
    }
    const admin = d.adminTo();
    if (admin.length) {
      try {
        const msg = buildInviteBonusAdminEmail({ inviter: inviter ? handleOf(inviter) : "a member", invited: invitedHandle, amount, reviewUrl: `${d.origin}/key-admin/posts#invite-bonuses` });
        out.admin = (await d.mailer.send({ to: admin.join(", "), ...msg })).sent;
      } catch {
        /* logged below */
      }
    }
  } catch {
    /* never throws */
  }
  console.log(`[key] invite bonus found: inviter email ${out.inviter ? "sent" : "not sent"}, admin email ${out.admin ? "sent" : "not sent"}`);
  return out;
}

/**
 * Right after a sale is credited (David, Dec 9 2026): look for this creator's invite bonus now,
 * instead of waiting for someone to open a queue. Only invited creators; safe to run any number
 * of times (syncInviteBonuses). Never throws. Note: a sale counts for the bonus only after its
 * check window (KEY_CONFIG.pendingHoldDays), so most bonuses are found by the daily job.
 */
export async function inviteBonusAfterSale(memberId: string, now: Date = new Date(), notify: Partial<InviteBonusNotifyDeps> = {}): Promise<void> {
  try {
    const [m] = await db.select({ invitedById: keyMembers.invitedById }).from(keyMembers).where(eq(keyMembers.id, memberId)).limit(1);
    if (m?.invitedById) await syncInviteBonuses(now, m.invitedById, keyShopify(), notify);
  } catch {
    /* the daily job and the queues find it later */
  }
}

/**
 * Admin decision on a pending invite bonus.
 *  - Approve → the sale is checked once more (a sale refunded in the meantime
 *    earns nothing: the row is voided instead). Then the row is marked
 *    approved and ONE cash payout row is queued for the inviter (David's
 *    decision, Dec 8 2026), paid the way they get the rest of their money, in
 *    the payout batch David signs off, under the same rules as commission.
 *  - Decline → the reason is recorded and nothing is added. A reason is required.
 * Pressing twice decides once; approving an already-approved row only makes
 * sure its payout row exists.
 */
export async function reviewInviteBonus(id: string, approve: boolean, by: string, reason: string | null, now = new Date()): Promise<{ ok: boolean; message: string }> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return { ok: false, message: "Missing bonus." };
  if (!approve) {
    const why = (reason ?? "").replace(/\s+/g, " ").trim().slice(0, KEY_CONFIG.inviteBonus.maxDeclineReasonChars);
    if (!why) return { ok: false, message: "Say why in a few words, for your own records." };
    const [declined] = await db
      .update(keyInviteBonuses)
      .set({ status: "declined", note: why, reviewedBy: by, reviewedAt: now })
      .where(and(eq(keyInviteBonuses.id, id), eq(keyInviteBonuses.status, "pending")))
      .returning({ id: keyInviteBonuses.id });
    return declined ? { ok: true, message: "Declined. No bonus was added." } : { ok: false, message: "That bonus was already decided." };
  }
  const [current] = await db.select().from(keyInviteBonuses).where(eq(keyInviteBonuses.id, id)).limit(1);
  if (!current || (current.status !== "pending" && current.status !== "approved")) return { ok: false, message: "That bonus was already decided." };
  if (current.status === "pending") {
    const rows = (await ledgerFor([current.invitedId])).get(current.invitedId) ?? [];
    if (!saleStillCounts(current.saleId, rows)) {
      await db
        .update(keyInviteBonuses)
        .set({ status: "void", note: "The sale was refunded before the bonus was approved.", reviewedAt: now })
        .where(and(eq(keyInviteBonuses.id, id), eq(keyInviteBonuses.status, "pending")));
      return { ok: false, message: "That sale was refunded, so there is no bonus. If they sell again, it will come back here." };
    }
    const flipped = await db
      .update(keyInviteBonuses)
      .set({ status: "approved", note: null, reviewedBy: by, reviewedAt: now })
      .where(and(eq(keyInviteBonuses.id, id), eq(keyInviteBonuses.status, "pending")))
      .returning({ id: keyInviteBonuses.id });
    if (!flipped.length) {
      // Someone else decided it in the same moment: only carry on if that decision was "approve".
      const [again] = await db.select({ status: keyInviteBonuses.status }).from(keyInviteBonuses).where(eq(keyInviteBonuses.id, id)).limit(1);
      if (again?.status !== "approved") return { ok: false, message: "That bonus was already decided." };
    }
  }
  const label = inviteBonusLabel(current.bonusCents);
  const [inviter] = await db.select({ payoutMethod: keyMembers.payoutMethod, payoutHandle: keyMembers.payoutHandle }).from(keyMembers).where(eq(keyMembers.id, current.inviterId)).limit(1);
  const made = await db
    .insert(keyPayouts)
    .values(inviteBonusPayout({ inviterId: current.inviterId, invitedId: current.invitedId, bonusCents: current.bonusCents, now, method: inviter?.payoutMethod, handle: inviter?.payoutHandle }))
    .onConflictDoNothing()
    .returning({ id: keyPayouts.id });
  const [payout] = made.length
    ? made
    : await db.select({ id: keyPayouts.id }).from(keyPayouts).where(and(eq(keyPayouts.memberId, current.inviterId), eq(keyPayouts.kind, INVITE_BONUS_KIND), eq(keyPayouts.period, current.invitedId))).limit(1);
  if (payout) await db.update(keyInviteBonuses).set({ payoutId: payout.id }).where(eq(keyInviteBonuses.id, id));
  return made.length ? { ok: true, message: `Approved. ${label} is added to the inviter's next payout. It goes out with the next payout batch you sign off.` } : { ok: true, message: `Already approved. The ${label} is queued or paid.` };
}

const person = (m: { email: string | null; name: string | null; shipTo: unknown; payoutHandle: string | null }): Person => ({ email: m.email, name: m.name, shipTo: (m.shipTo ?? null) as Person["shipTo"], payoutHandle: m.payoutHandle });

/** Back Room queue: invite bonuses, waiting first, with the qualifying sale and the signs to look at. */
export async function listInviteBonuses() {
  const rows = await db
    .select()
    .from(keyInviteBonuses)
    .where(ne(keyInviteBonuses.status, "void"))
    .orderBy(sql`case when ${keyInviteBonuses.status} = 'pending' then 0 else 1 end`, desc(keyInviteBonuses.createdAt))
    .limit(100);
  if (!rows.length) return [];
  const memberIds = [...new Set(rows.flatMap((r) => [r.inviterId, r.invitedId]))];
  const saleIds = rows.map((r) => r.saleId).filter((v): v is string => Boolean(v));
  const invitedIds = [...new Set(rows.map((r) => r.invitedId))];
  const payoutIds = rows.map((r) => r.payoutId).filter((v): v is string => Boolean(v));
  const [members, sales, ledger, payouts] = await Promise.all([
    db.select().from(keyMembers).where(inArray(keyMembers.id, memberIds)),
    saleIds.length
      ? db
          .select({ s: keyAttributedOrders, receiptNumber: keyReceipts.receiptNumber, storeNumber: keyReceipts.storeNumber })
          .from(keyAttributedOrders)
          .leftJoin(keyReceipts, eq(keyAttributedOrders.receiptId, keyReceipts.id))
          .where(inArray(keyAttributedOrders.id, saleIds))
      : Promise.resolve([]),
    ledgerFor(invitedIds),
    payoutIds.length ? db.select({ id: keyPayouts.id, status: keyPayouts.status, batchId: keyPayouts.batchId, message: keyPayouts.message, cashCents: keyPayouts.cashCents, creditCents: keyPayouts.creditCents, kind: keyPayouts.kind }).from(keyPayouts).where(inArray(keyPayouts.id, payoutIds)) : Promise.resolve([]),
  ]);
  const byMember = new Map(members.map((m) => [m.id, m]));
  const bySale = new Map(sales.map((x) => [x.s.id, x]));
  const byPayout = new Map(payouts.map((p) => [p.id, p]));
  return rows.map((b) => {
    const inviter = byMember.get(b.inviterId);
    const invited = byMember.get(b.invitedId);
    const sale = b.saleId ? bySale.get(b.saleId) : undefined;
    const all = ledger.get(b.invitedId) ?? [];
    const saleCount = all.filter((r) => bottlesStillCounting(r, all) > 0).length;
    const payout = b.payoutId ? byPayout.get(b.payoutId) : undefined;
    return {
      b,
      inviter: inviter ? { handle: handleOf(inviter), memberNo: inviter.memberNo, email: inviter.email } : null,
      invited: invited ? { handle: handleOf(invited), memberNo: invited.memberNo, joinedAt: invited.joinedAt } : null,
      sale: sale ? { source: sale.s.source, orderName: sale.s.orderName, receiptNumber: sale.receiptNumber, storeNumber: sale.storeNumber, orderedAt: sale.s.orderedAt, bottles: sale.s.bottles, netCents: sale.s.netCents, matchedBy: sale.s.matchedBy, newCustomer: sale.s.newCustomer } : null,
      signals: inviter && invited ? selfDealingSignals({ flags: sale ? ((sale.s.buyerFlags as string[] | null) ?? null) : null, invitedSaleCount: saleCount, inviter: person(inviter), invited: person(invited) }) : [],
      /** Where the payout stands once approved. */
      credit: (b.status !== "approved" ? null : !payout ? "missing" : payout.batchId ? (payout.status === "sent" ? "issued" : "in_batch") : "queued") as "missing" | "queued" | "in_batch" | "issued" | null,
      /** Approved before Dec 8 2026 as flat store credit (it stays that way); otherwise cash with the payout. */
      legacyCredit: Boolean(payout && payout.cashCents <= 0 && payout.creditCents > 0),
    };
  });
}

export async function inviteBonusWaitingCount(): Promise<number> {
  const [row] = await db.select({ c: sql<number>`count(*)` }).from(keyInviteBonuses).where(eq(keyInviteBonuses.status, "pending"));
  return n(row?.c);
}

/** Share Key: for each creator this member invited, where their invite bonus stands. Declined and voided ones read as plain "Joined". */
export async function inviteBonusStates(inviterId: string): Promise<Map<string, { state: "pending" | "added"; cents: number }>> {
  const rows = await db
    .select({ invitedId: keyInviteBonuses.invitedId, status: keyInviteBonuses.status, cents: keyInviteBonuses.bonusCents })
    .from(keyInviteBonuses)
    .where(and(eq(keyInviteBonuses.inviterId, inviterId), inArray(keyInviteBonuses.status, ["pending", "approved"])));
  return new Map(rows.map((r) => [r.invitedId, { state: r.status === "approved" ? ("added" as const) : ("pending" as const), cents: r.cents }]));
}
