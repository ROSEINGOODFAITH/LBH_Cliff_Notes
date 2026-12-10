/**
 * The Key — sales (server only): Shopify order attribution with leaked-code
 * protection, refund reversals, the Held sales queue, per-code usage, and
 * Ulta receipts. Rules live in leak.ts / money.ts / receipts.ts.
 */
import { and, desc, eq, gte, inArray, isNull, lt, ne, sql } from "drizzle-orm";
import { db } from "@/db";
import { affiliates, events, keyAttributedOrders, keyLinks, keyMembers, keyPosts, keyReceipts } from "@/db/schema";
import { KEY_CONFIG } from "./config";
import { adjustmentStatus, bottlesSold, refundReversal } from "./money";
import { memberCommissionCents, memberRate } from "./rates";
import { codeEarnsCredit, codeStateAt, judgeAttribution, spikeTimeline, type DayCount, type HoldReason } from "./leak";
import { addressKey, judgeReceipt, miniBudget, miniRoute, personKey, receiptDedupeKey, type ReviewReason } from "./receipts";
import { keyEmail, keyShopify, type KeyEmailAdapter, type KeyShopifyAdapter } from "./adapters";
import { buildMiniClaimEmail, buildReceiptRejectedEmail } from "./receipt-emails";
import { slugFor } from "./vanity";
import { bottlesInOrder, buyerOf, extractAttribution, isGiftCardOnlyOrder, orderNetCents, orderNotPaidYet, refundTotals, type ShopifyOrderPayload, type ShopifyRefundPayload } from "./shopify-order";
import { buyerFlags, newCustomerFromLookup, newCustomerFromPayload, type Person } from "./invite-bonus";
import { activeLinkForSlug, handleOf, monthStart, n, type KeyLink, type KeyMember } from "./service";
import { announceSale } from "./lounge-service";
import { usedOwnTrialCode } from "./filter";
import { promoteTrialIfEarned, unpauseMember } from "./filter-service";
import { inviteBonusAfterSale } from "./invite-bonus-service";
import { noteTrialCodeUsed } from "./onboarding-service";

export type KeyReceipt = typeof keyReceipts.$inferSelect;
export type KeySale = typeof keyAttributedOrders.$inferSelect;

const DAY = 86_400_000;
const utcDayStart = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));

/* ============================================================ attribution */

/** Code-only Shopify orders on a code in a window (credited, held or rejected — every use counts as a use). */
async function codeOnlyUses(code: string, from: Date, to: Date): Promise<number> {
  const [row] = await db
    .select({ c: sql<number>`count(*)` })
    .from(keyAttributedOrders)
    .where(and(eq(keyAttributedOrders.source, "shopify"), eq(keyAttributedOrders.matchedBy, "code"), eq(keyAttributedOrders.code, code), gte(keyAttributedOrders.orderedAt, from), lt(keyAttributedOrders.orderedAt, to)));
  return n(row?.c);
}

export interface Attribution {
  memberId: string;
  linkId: string | null;
  postNumber: number | null;
  code: string | null;
  matchedBy: "link" | "code";
  status: "credited" | "held";
  holdReasons: HoldReason[];
}

/**
 * "The code gives the discount, the link gives the credit."
 *  1. creator link on the order → credited automatically;
 *  2. code only → credited unless flagged (coupon-site referrer, or a spike in
 *     code-only uses) — flagged orders are HELD for admin review;
 *  3. an expired / disabled / rotated-away code earns nothing on its own.
 */
export async function resolveAttribution(order: ShopifyOrderPayload, orderedAt: Date): Promise<Attribution | null> {
  const sig = extractAttribution(order);

  // Which creator code (if any) was used, and is it still earning credit?
  let codeLink: KeyLink | null = null;
  let liveCode = false;
  if (sig.codes.length) {
    const links = await db.select().from(keyLinks).where(inArray(keyLinks.code, sig.codes));
    codeLink = links.find((l) => codeEarnsCredit(l, orderedAt)) ?? links[0] ?? null;
    liveCode = Boolean(codeLink && codeEarnsCredit(codeLink, orderedAt));
  }

  // 1 · the link.
  if (sig.vanity) {
    const link = (await activeLinkForSlug(slugFor(sig.vanity, sig.postNumber))) ?? (await activeLinkForSlug(sig.vanity));
    if (link) {
      const sameMemberCode = codeLink && codeLink.memberId === link.memberId ? codeLink.code : null;
      return { memberId: link.memberId, linkId: link.id, postNumber: link.postNumber, code: sameMemberCode, matchedBy: "link", status: "credited", holdReasons: [] };
    }
  }

  // 2 · code only.
  if (codeLink && liveCode) {
    const day = utcDayStart(orderedAt);
    const [today, trailing] = await Promise.all([
      codeOnlyUses(codeLink.code, day, new Date(day.getTime() + DAY)),
      codeOnlyUses(codeLink.code, new Date(day.getTime() - KEY_CONFIG.leakProtection.trailingDays * DAY), day),
    ]);
    const verdict = judgeAttribution({ hasLink: false, hasCode: true, referrer: sig.referrer, landingSite: sig.landingSite, codeOnlyUsesToday: today + 1, trailingCodeOnlyUses: trailing });
    if (verdict.credit === "none") return null;
    return { memberId: codeLink.memberId, linkId: codeLink.id, postNumber: codeLink.postNumber, code: codeLink.code, matchedBy: "code", status: verdict.credit, holdReasons: verdict.reasons };
  }

  // Existing CRM affiliate codes that belong to a member behave like a main code (code only → same checks).
  if (sig.codes.length && !codeLink) {
    const [aff] = await db
      .select({ creatorId: affiliates.creatorId, code: affiliates.discountCode })
      .from(affiliates)
      .where(inArray(sql`upper(${affiliates.discountCode})`, sig.codes))
      .limit(1);
    if (aff) {
      const [m] = await db.select({ id: keyMembers.id }).from(keyMembers).where(eq(keyMembers.creatorId, aff.creatorId)).limit(1);
      if (m) {
        const code = aff.code.toUpperCase();
        const day = utcDayStart(orderedAt);
        const [today, trailing] = await Promise.all([codeOnlyUses(code, day, new Date(day.getTime() + DAY)), codeOnlyUses(code, new Date(day.getTime() - KEY_CONFIG.leakProtection.trailingDays * DAY), day)]);
        const verdict = judgeAttribution({ hasLink: false, hasCode: true, referrer: sig.referrer, landingSite: sig.landingSite, codeOnlyUsesToday: today + 1, trailingCodeOnlyUses: trailing });
        if (verdict.credit !== "none") return { memberId: m.id, linkId: null, postNumber: null, code, matchedBy: "code", status: verdict.credit, holdReasons: verdict.reasons };
      }
    }
  }
  return null;
}

/**
 * Was this order the buyer's first ever Laurel Bath House order (a brand-new
 * customer)? The webhook's own customer order count first; when it does not
 * carry one and `ask` is set, Shopify is asked (read only: the customer's
 * earliest order). null = not known (mock mode, no customer, an error).
 */
export async function newCustomerOfOrder(order: ShopifyOrderPayload, ask: boolean, shopify: Pick<KeyShopifyAdapter, "orderCustomerHistory"> = keyShopify()): Promise<boolean | null> {
  const fromPayload = newCustomerFromPayload(order);
  if (fromPayload !== null || !ask) return fromPayload;
  try {
    const h = await shopify.orderCustomerHistory(String(order.admin_graphql_api_id ?? order.id));
    return h.ok ? newCustomerFromLookup({ orderId: String(order.id), firstOrderId: h.firstOrderId, numberOfOrders: h.numberOfOrders, hasCustomer: h.hasCustomer }) : null;
  } catch {
    return null; // never lose a sale over this; the Back Room asks again when it opens the invite bonuses
  }
}

export async function attributeShopifyOrder(order: ShopifyOrderPayload): Promise<{ status: "recorded" | "held" | "duplicate" | "unattributed" | "ignored"; memberId?: string }> {
  if (order.test || order.cancelled_at) return { status: "ignored" };
  // orders/create for an order still waiting on its payment is not a sale (it would stay credited if it is never paid).
  if (orderNotPaidYet(order)) return { status: "ignored" };
  // Gift cards never earn (David, Dec 8 2026): an order of only gift cards is not a sale for anyone.
  if (isGiftCardOnlyOrder(order)) return { status: "ignored" };
  // A trial code on the order: that one-time code is spent, so Home stops offering it. Never holds up the sale.
  await noteTrialCodeUsed(extractAttribution(order).codes).catch(() => {});
  const parsed = new Date(order.processed_at ?? order.created_at ?? Date.now());
  const orderedAt = Number.isNaN(parsed.getTime()) ? new Date() : parsed;
  const match = await resolveAttribution(order, orderedAt);
  if (!match) return { status: "unattributed" };
  const [member] = await db.select().from(keyMembers).where(eq(keyMembers.id, match.memberId)).limit(1);
  if (!member || member.status === "removed") return { status: "unattributed" };
  // A trial member's own 50% bottle is their purchase, not a sale for them.
  if (usedOwnTrialCode(extractAttribution(order).codes, member.trialCode)) return { status: "unattributed" };
  // Did the buyer look like this creator, or like the creator who invited them? Flags only; the shopper's details are not kept.
  const [inviter] = member.invitedById ? await db.select().from(keyMembers).where(eq(keyMembers.id, member.invitedById)).limit(1) : [];
  const flags = buyerFlags(buyerOf(order), member as Person, (inviter ?? null) as Person | null);
  // A trial member buying through their own link (no trial code) is still their own purchase: HELD, so it can't put them on the VIP List by itself.
  if (!member.vip && member.trialStartedAt && flags.includes("buyer_is_creator")) {
    match.status = "held";
    match.holdReasons = [...match.holdReasons, { kind: "trial_self_purchase" }];
  }
  // Paused (use it or lose it): the sale is kept but HELD, so David decides. Nothing is lost, nothing pays on its own.
  if (member.status === "paused" && match.status === "credited") {
    match.status = "held";
    match.holdReasons = [...match.holdReasons, { kind: "paused" }];
  } else if (member.status === "paused") match.holdReasons = [...match.holdReasons, { kind: "paused" }];

  const net = orderNetCents(order);
  const bottles = bottlesSold(bottlesInOrder(order));
  let postId: string | null = null;
  if (match.postNumber) {
    const [p] = await db.select({ id: keyPosts.id }).from(keyPosts).where(and(eq(keyPosts.memberId, member.id), eq(keyPosts.postNumber, match.postNumber))).limit(1);
    postId = p?.id ?? null;
  }
  // New customer or repeat? Only the yes/no is kept. Shopify is asked only when it can matter: an invited creator while the invite bonus is on.
  const newCustomer = await newCustomerOfOrder(order, Boolean(member.invitedById && KEY_CONFIG.inviteBonus.enabled));
  const inserted = await db
    .insert(keyAttributedOrders)
    .values({
      source: "shopify",
      externalId: String(order.id),
      buyerFlags: flags,
      newCustomer,
      shopifyOrderId: String(order.id),
      memberId: member.id,
      postId,
      linkId: match.linkId,
      matchedBy: match.matchedBy,
      code: match.code,
      status: match.status,
      holdReasons: match.holdReasons,
      referrer: order.referring_site?.slice(0, 500) ?? null,
      landingSite: order.landing_site?.slice(0, 500) ?? null,
      orderName: order.name ?? null,
      netCents: net,
      bottles,
      // The member's own rate when the team set one, else the standard link rate. The cents are stored, so this sale keeps this rate.
      commissionCents: memberCommissionCents(net, "shopify", member),
      orderedAt,
    })
    .onConflictDoNothing()
    .returning({ id: keyAttributedOrders.id });
  // A refund that came in before this order was kept for it: apply it now, before anything counts the sale
  // (safe to repeat, so a retried order tries again).
  const early = await applyEarlyRefunds(String(order.id));
  if (!inserted.length) return { status: "duplicate", memberId: member.id };
  if (match.status === "held") return { status: "held", memberId: member.id };
  // The sale's own time picks the quarter the rank shout-out is about (a late webhook must not rank it in the next quarter).
  await announceSale(member.id, early ? await creditedBottlesOfOrder(String(order.id)) : bottles, orderedAt);
  await promoteTrialIfEarned(member.id).catch(() => false); // a trial member's first sale: onto the VIP List
  await inviteBonusAfterSale(member.id); // an invited creator's sale: look for their inviter's bonus now (never throws)
  return { status: "recorded", memberId: member.id };
}

/** events.type for a refund that came in before its order (see reverseShopifyRefund). */
const EARLY_REFUND = "key.refund.early";

async function saleForOrder(orderId: string): Promise<KeySale | undefined> {
  const [sale] = await db
    .select()
    .from(keyAttributedOrders)
    .where(and(eq(keyAttributedOrders.source, "shopify"), eq(keyAttributedOrders.externalId, orderId)))
    .limit(1);
  return sale;
}

/**
 * Keep a refund whose order has no sale here (yet), once per refund id, in the
 * events table: only what the reversal reads (line quantities, subtotals, price,
 * SKU, gift card), never the shopper. Most are refunds of orders no creator
 * sold, which simply never get used.
 */
async function keepEarlyRefund(orderId: string, refund: ShopifyRefundPayload): Promise<void> {
  const key = `${orderId}:refund:${refund.id}`;
  const [seen] = await db
    .select({ id: events.id })
    .from(events)
    .where(and(eq(events.type, EARLY_REFUND), sql`${events.payload}->>'key' = ${key}`))
    .limit(1);
  if (seen) return;
  const kept: ShopifyRefundPayload = {
    id: refund.id,
    order_id: refund.order_id,
    refund_line_items: (refund.refund_line_items ?? []).map((r) => ({
      quantity: r.quantity,
      subtotal: r.subtotal,
      line_item: r.line_item ? { quantity: r.line_item.quantity, price: r.line_item.price, sku: r.line_item.sku ?? null, gift_card: r.line_item.gift_card } : undefined,
    })),
  };
  await db.insert(events).values({ type: EARLY_REFUND, payload: { key, orderId, refund: kept } });
}

/** Apply every refund kept for this order before its sale was recorded. Each refund applies once (see reverseShopifyRefund). True = one was applied now. */
async function applyEarlyRefunds(orderId: string): Promise<boolean> {
  const kept = await db
    .select({ payload: events.payload })
    .from(events)
    .where(and(eq(events.type, EARLY_REFUND), sql`${events.payload}->>'orderId' = ${orderId}`));
  let applied = false;
  for (const k of kept) {
    const refund = (k.payload as { refund?: ShopifyRefundPayload } | null)?.refund;
    if (refund && (await reverseShopifyRefund(refund)).status === "reversed") applied = true;
  }
  return applied;
}

/** Bottles a Shopify order still counts for: its credited sale plus its credited refund reversals (negative). */
async function creditedBottlesOfOrder(orderId: string): Promise<number> {
  const [row] = await db
    .select({ b: sql<number>`coalesce(sum(${keyAttributedOrders.bottles}), 0)` })
    .from(keyAttributedOrders)
    .where(and(eq(keyAttributedOrders.status, "credited"), eq(keyAttributedOrders.shopifyOrderId, orderId)));
  return n(row?.b);
}

/**
 * Refund → negative ledger adjustment (idempotent per refund id). It follows
 * the sale it reverses: credited → nets out of the next payout (or, if the
 * sale was already paid, out of future earnings); held → held with it;
 * rejected → rejected (nothing was credited).
 * A refund can arrive before its order (webhooks are not in order): it is kept
 * (not_attributed) and applied the moment that order's sale is recorded.
 */
export async function reverseShopifyRefund(refund: ShopifyRefundPayload): Promise<{ status: "reversed" | "duplicate" | "not_attributed" | "nothing_to_reverse" }> {
  const orderId = String(refund.order_id);
  let sale = await saleForOrder(orderId);
  if (!sale) {
    await keepEarlyRefund(orderId, refund);
    // The order may have been recorded while this was kept (it would have missed it): look once more.
    sale = await saleForOrder(orderId);
    if (!sale) return { status: "not_attributed" };
  }
  const externalId = `${orderId}:refund:${refund.id}`;
  const [seen] = await db
    .select({ id: keyAttributedOrders.id })
    .from(keyAttributedOrders)
    .where(and(eq(keyAttributedOrders.source, "adjustment"), eq(keyAttributedOrders.externalId, externalId)))
    .limit(1);
  if (seen) return { status: "duplicate" };
  const [prev] = await db
    .select({
      net: sql<number>`coalesce(sum(${keyAttributedOrders.netCents}), 0)`,
      commission: sql<number>`coalesce(sum(${keyAttributedOrders.commissionCents}), 0)`,
      bottles: sql<number>`coalesce(sum(${keyAttributedOrders.bottles}), 0)`,
    })
    .from(keyAttributedOrders)
    .where(and(eq(keyAttributedOrders.source, "adjustment"), eq(keyAttributedOrders.shopifyOrderId, orderId)));
  const totals = refundTotals(refund);
  const delta = refundReversal(sale, {
    refundedNetCents: totals.netCents,
    refundedBottles: totals.bottles,
    alreadyReversed: { netCents: n(prev?.net), commissionCents: n(prev?.commission), bottles: n(prev?.bottles) },
  });
  if (!delta.netCents && !delta.commissionCents && !delta.bottles) return { status: "nothing_to_reverse" };
  const inserted = await db
    .insert(keyAttributedOrders)
    .values({
      source: "adjustment",
      externalId,
      shopifyOrderId: orderId,
      memberId: sale.memberId,
      postId: sale.postId,
      linkId: sale.linkId,
      matchedBy: "refund",
      code: sale.code,
      status: adjustmentStatus(sale.status),
      orderName: sale.orderName,
      ...delta,
      // The reversal carries the SALE's date: it lands in the same period as the sale and clears the hold with it.
      orderedAt: sale.orderedAt,
    })
    .onConflictDoNothing()
    .returning({ id: keyAttributedOrders.id });
  return { status: inserted.length ? "reversed" : "duplicate" };
}

/* ============================================================ held sales */

export async function listHeldSales() {
  const rows = await db
    .select({ s: keyAttributedOrders, tiktokHandle: keyMembers.tiktokHandle, igHandle: keyMembers.igHandle, vanity: keyMembers.vanity, memberNo: keyMembers.memberNo })
    .from(keyAttributedOrders)
    .innerJoin(keyMembers, eq(keyAttributedOrders.memberId, keyMembers.id))
    .where(and(eq(keyAttributedOrders.status, "held"), ne(keyAttributedOrders.source, "adjustment")))
    .orderBy(desc(keyAttributedOrders.orderedAt))
    .limit(200);
  return rows.map((r) => ({ sale: r.s, handle: handleOf(r), memberNo: r.memberNo, reasons: (r.s.holdReasons ?? []) as HoldReason[] }));
}

export async function heldSalesCount(): Promise<number> {
  const [row] = await db
    .select({ c: sql<number>`count(*)` })
    .from(keyAttributedOrders)
    .where(and(eq(keyAttributedOrders.status, "held"), ne(keyAttributedOrders.source, "adjustment")));
  return n(row?.c);
}

/**
 * How many of ONE member's sales are held for review right now (every hold reason; refund
 * adjustments are not sales). The creator sees this count only, never an amount: see heldSalesLine.
 */
export async function memberHeldSalesCount(memberId: string): Promise<number> {
  const [row] = await db
    .select({ c: sql<number>`count(*)` })
    .from(keyAttributedOrders)
    .where(and(eq(keyAttributedOrders.memberId, memberId), eq(keyAttributedOrders.status, "held"), ne(keyAttributedOrders.source, "adjustment")));
  return n(row?.c);
}

/**
 * Admin decision on a held sale: approve → credit, reject → no credit. Any
 * refund adjustments held with the sale are released or thrown away with it.
 * Approving a sale held because the member was paused also un-pauses them
 * (the same as the team's Un-pause: a fresh 30 days), then the VIP check runs,
 * so a trial member's approved sale puts them on the VIP List (one email).
 */
export async function reviewHeldSale(id: string, approve: boolean, by: string, now: Date = new Date(), mailer?: KeyEmailAdapter): Promise<{ ok: boolean; message: string }> {
  const next = approve ? "credited" : "rejected";
  const [sale] = await db
    .update(keyAttributedOrders)
    .set({ status: next, reviewedBy: by, reviewedAt: now })
    .where(and(eq(keyAttributedOrders.id, id), eq(keyAttributedOrders.status, "held")))
    .returning();
  if (!sale) return { ok: false, message: "That sale was already decided." };
  if (sale.shopifyOrderId) {
    await db
      .update(keyAttributedOrders)
      .set({ status: next, reviewedBy: by, reviewedAt: now })
      .where(and(eq(keyAttributedOrders.source, "adjustment"), eq(keyAttributedOrders.shopifyOrderId, sale.shopifyOrderId), eq(keyAttributedOrders.status, "held")));
  }
  if (approve) {
    const [net] = await db
      .select({ b: sql<number>`coalesce(sum(${keyAttributedOrders.bottles}), 0)` })
      .from(keyAttributedOrders)
      .where(and(eq(keyAttributedOrders.status, "credited"), sale.shopifyOrderId ? eq(keyAttributedOrders.shopifyOrderId, sale.shopifyOrderId) : eq(keyAttributedOrders.id, sale.id)));
    await announceSale(sale.memberId, n(net?.b), sale.orderedAt);
    const heldForPause = ((sale.holdReasons ?? []) as HoldReason[]).some((r) => r.kind === "paused");
    const unpaused = heldForPause ? await unpauseMember(sale.memberId, now).catch(() => false) : false;
    await promoteTrialIfEarned(sale.memberId, now, mailer).catch(() => false);
    await inviteBonusAfterSale(sale.memberId, now, mailer ? { mailer } : {});
    if (unpaused) return { ok: true, message: "Approved — the creator is credited and un-paused (a fresh 30 days)." };
  }
  return { ok: true, message: approve ? "Approved — the creator is credited." : "Rejected — no credit." };
}

/* =========================================================== code usage */

/** Per-code daily code-only uses (last `days` days) with the spike line — shows where a spike starts. */
export async function codeUsage(code: string, days = 30, now = new Date()) {
  const from = new Date(utcDayStart(now).getTime() - (days - 1) * DAY);
  const rows = await db
    .select({
      day: sql<string>`to_char(${keyAttributedOrders.orderedAt} at time zone 'UTC', 'YYYY-MM-DD')`,
      matchedBy: keyAttributedOrders.matchedBy,
      status: keyAttributedOrders.status,
      c: sql<number>`count(*)`,
    })
    .from(keyAttributedOrders)
    .where(and(eq(keyAttributedOrders.source, "shopify"), eq(keyAttributedOrders.code, code), gte(keyAttributedOrders.orderedAt, from)))
    .groupBy(sql`1`, keyAttributedOrders.matchedBy, keyAttributedOrders.status);
  const codeOnly = new Map<string, number>();
  const withLink = new Map<string, number>();
  const held = new Map<string, number>();
  for (const r of rows) {
    const target = r.matchedBy === "code" ? codeOnly : withLink;
    target.set(r.day, (target.get(r.day) ?? 0) + n(r.c));
    if (r.status === "held") held.set(r.day, (held.get(r.day) ?? 0) + n(r.c));
  }
  const series: DayCount[] = [];
  for (let i = 0; i < days; i++) {
    const day = new Date(from.getTime() + i * DAY).toISOString().slice(0, 10);
    series.push({ day, uses: codeOnly.get(day) ?? 0 });
  }
  const timeline = spikeTimeline(series);
  return { code, spikeStart: timeline.spikeStart, days: timeline.days.map((d) => ({ ...d, withLink: withLink.get(d.day) ?? 0, held: held.get(d.day) ?? 0 })) };
}

/** Admin code list: every code with its state and recent use. */
export async function codesOverview(now = new Date()) {
  const since = new Date(now.getTime() - KEY_CONFIG.leakProtection.trailingDays * DAY);
  const [links, use] = await Promise.all([
    db
      .select({ l: keyLinks, tiktokHandle: keyMembers.tiktokHandle, igHandle: keyMembers.igHandle, vanity: keyMembers.vanity, memberNo: keyMembers.memberNo })
      .from(keyLinks)
      .innerJoin(keyMembers, eq(keyLinks.memberId, keyMembers.id))
      .orderBy(desc(keyLinks.createdAt))
      .limit(400),
    db
      .select({
        code: keyAttributedOrders.code,
        total: sql<number>`count(*)`,
        codeOnly: sql<number>`coalesce(sum(case when ${keyAttributedOrders.matchedBy} = 'code' then 1 else 0 end), 0)`,
        held: sql<number>`coalesce(sum(case when ${keyAttributedOrders.status} = 'held' then 1 else 0 end), 0)`,
      })
      .from(keyAttributedOrders)
      .where(and(eq(keyAttributedOrders.source, "shopify"), gte(keyAttributedOrders.orderedAt, since)))
      .groupBy(keyAttributedOrders.code),
  ]);
  const byCode = new Map(use.filter((u) => u.code).map((u) => [u.code as string, u]));
  return links.map((r) => {
    const u = byCode.get(r.l.code);
    return { link: r.l, handle: handleOf(r), memberNo: r.memberNo, state: codeStateAt(r.l, now), recent: { total: n(u?.total), codeOnly: n(u?.codeOnly), held: n(u?.held) } };
  });
}

/* =============================================================== receipts */

async function minisThisMonth(now = new Date()): Promise<number> {
  const [row] = await db
    .select({ c: sql<number>`count(*)` })
    .from(keyReceipts)
    .where(and(gte(keyReceipts.createdAt, monthStart(now)), inArray(keyReceipts.miniStatus, ["to_ship", "invited", "shipped"]), inArray(keyReceipts.status, ["pending", "approved"])));
  return n(row?.c);
}

export async function miniBudgetNow() {
  return miniBudget(await minisThisMonth());
}

export async function submitReceipt(args: {
  member: KeyMember;
  postNumber: number | null;
  imageUrl: string;
  receiptNumber: string | null;
  storeNumber: string | null;
  purchaseDate: string | null;
  totalCents: number | null;
  bottles: number;
  ocrSawNoLbhItem: boolean;
  /** The reader was off or unsure and the shopper typed nothing: review, never auto-approve. */
  ocrUnsure?: boolean;
  miniPick: string | null;
  shopperEmail: string;
  /** Older receipts only: the shopper's address. New receipts leave it out (Shopify checkout collects it). */
  shipTo?: Record<string, string | null> | null;
  ocr: unknown;
}): Promise<{ status: "approved" | "pending" | "duplicate"; sendMini: boolean }> {
  const dedupeKey = receiptDedupeKey(args);
  const pKey = personKey(args.shopperEmail);
  const aKey = addressKey(args.shipTo);
  const live = inArray(keyReceipts.status, ["pending", "approved"]);
  const [dupe, person, address, budget] = await Promise.all([
    dedupeKey ? db.select({ id: keyReceipts.id }).from(keyReceipts).where(eq(keyReceipts.dedupeKey, dedupeKey)).limit(1) : Promise.resolve([]),
    pKey ? db.select({ id: keyReceipts.id }).from(keyReceipts).where(and(eq(keyReceipts.personKey, pKey), live)).limit(1) : Promise.resolve([]),
    aKey ? db.select({ id: keyReceipts.id }).from(keyReceipts).where(and(eq(keyReceipts.addressKey, aKey), live)).limit(1) : Promise.resolve([]),
    miniBudgetNow(),
  ]);
  const verdict = judgeReceipt({
    dedupeKey,
    isDuplicate: dupe.length > 0,
    totalCents: args.totalCents,
    bottles: args.bottles,
    repeatPerson: person.length > 0,
    repeatAddress: address.length > 0,
    budgetHasRoom: budget.hasRoom,
    ocrSawNoLbhItem: args.ocrSawNoLbhItem,
    ocrUnsure: args.ocrUnsure,
    creatorPaused: args.member.status === "paused",
    // A trial member sending in their own receipt: the same rule as their own Shopify order (never their sale on its own).
    trialSelfPurchase: args.member.vip === false && Boolean(args.member.trialStartedAt) && buyerFlags({ email: args.shopperEmail, name: args.shipTo?.name ?? null, address: args.shipTo ?? null }, args.member as Person, null).includes("buyer_is_creator"),
  });
  let postId: string | null = null;
  if (args.postNumber) {
    const [p] = await db.select({ id: keyPosts.id }).from(keyPosts).where(and(eq(keyPosts.memberId, args.member.id), eq(keyPosts.postNumber, args.postNumber))).limit(1);
    postId = p?.id ?? null;
  }
  const isDupe = verdict.decision === "duplicate";
  const [receipt] = await db
    .insert(keyReceipts)
    .values({
      memberId: args.member.id,
      postId,
      imageUrl: args.imageUrl,
      receiptNumber: args.receiptNumber,
      storeNumber: args.storeNumber,
      purchaseDate: args.purchaseDate,
      totalCents: args.totalCents,
      bottles: Math.max(1, bottlesSold(args.bottles)),
      dedupeKey: isDupe ? null : dedupeKey,
      miniPick: args.miniPick,
      miniStatus: verdict.sendMini ? "to_ship" : "none",
      shopperEmail: args.shopperEmail,
      personKey: pKey,
      addressKey: aKey,
      shipTo: args.shipTo ?? null,
      ocr: args.ocr as object,
      reviewReasons: verdict.reasons,
      status: isDupe ? "duplicate" : "pending",
    })
    .onConflictDoNothing()
    .returning();
  if (!receipt) return { status: "duplicate", sendMini: false }; // lost a race on the dedupe key
  if (verdict.decision === "auto_approve") {
    await approveReceipt(receipt.id, "auto", true);
    return { status: "approved", sendMini: verdict.sendMini };
  }
  return { status: isDupe ? "duplicate" : "pending", sendMini: verdict.sendMini };
}

/**
 * Approve → credit the creator through one ledger row. One receipt bottle =
 * one Bottle Sold. The creator earns the Ulta receipt rate on the receipt
 * amount (the link rate applies only to link and code sales). Idempotent.
 * Approving a receipt sent in while the creator was paused also un-pauses them,
 * the same as approving a sale held for the pause (a fresh 30 days).
 */
export async function approveReceipt(id: string, reviewer: string, auto = false, fix?: { bottles?: number | null; totalCents?: number | null }, deps?: MiniClaimDeps, now: Date = new Date()): Promise<boolean> {
  // The shopper no longer types the receipt details: the reviewer can set bottles and the LBH amount as they approve.
  const bottlesFix = fix?.bottles != null && Number.isFinite(fix.bottles) ? Math.min(Math.max(Math.round(fix.bottles), 1), 20) : null;
  const totalFix = fix?.totalCents != null && Number.isFinite(fix.totalCents) && fix.totalCents > 0 ? Math.round(fix.totalCents) : null;
  const [r] = await db
    .update(keyReceipts)
    .set({ status: "approved", reviewedBy: reviewer, reviewedAt: now, autoApproved: auto, ...(bottlesFix ? { bottles: bottlesFix } : {}), ...(totalFix ? { totalCents: totalFix } : {}) })
    .where(and(eq(keyReceipts.id, id), eq(keyReceipts.status, "pending")))
    .returning();
  if (!r) return false;
  const net = r.totalCents ?? r.bottles * KEY_CONFIG.receipts.fallbackBottleNetCents;
  const bottles = bottlesSold(r.bottles);
  // Did the shopper who sent the receipt look like this creator, or like the creator who invited them?
  const [creator] = await db.select().from(keyMembers).where(eq(keyMembers.id, r.memberId)).limit(1);
  const [inviter] = creator?.invitedById ? await db.select().from(keyMembers).where(eq(keyMembers.id, creator.invitedById)).limit(1) : [];
  const ship = (r.shipTo ?? null) as { name?: string | null; address1?: string | null; address2?: string | null; zip?: string | null } | null;
  const flags = creator ? buyerFlags({ email: r.shopperEmail, name: ship?.name ?? null, address: ship }, creator as Person, (inviter ?? null) as Person | null) : null;
  const when = r.purchaseDate ? new Date(`${r.purchaseDate}T12:00:00Z`) : r.createdAt;
  const orderedAt = Number.isNaN(when.getTime()) || when.getTime() < r.createdAt.getTime() - 60 * DAY ? r.createdAt : new Date(Math.max(when.getTime(), r.createdAt.getTime()));
  const inserted = await db
    .insert(keyAttributedOrders)
    .values({
      source: "ulta_receipt",
      externalId: r.id,
      receiptId: r.id,
      memberId: r.memberId,
      postId: r.postId,
      matchedBy: "receipt",
      status: "credited",
      buyerFlags: flags,
      netCents: net,
      bottles,
      commissionCents: memberCommissionCents(net, "ulta_receipt", creator),
      // The 3-day hold runs from when the shopper sent the receipt (never earlier), not from the purchase date on it.
      orderedAt,
    })
    .onConflictDoNothing()
    .returning({ id: keyAttributedOrders.id });
  if (inserted.length) {
    await announceSale(r.memberId, bottles, orderedAt);
    if (((r.reviewReasons ?? []) as ReviewReason[]).includes("creator_paused")) await unpauseMember(r.memberId, now).catch(() => false);
    await promoteTrialIfEarned(r.memberId, now).catch(() => false);
  }
  // The shopper's free mini: a $0 claim link by email (older receipts with an address are shipped by hand).
  if (r.miniStatus === "to_ship" && miniRoute(r.shipTo) === "claim_link") {
    try {
      await sendMiniClaim(r.id, deps);
    } catch {
      /* never undo an approval over the mini; the Back Room shows it and can retry */
    }
  }
  return true;
}

export interface MiniClaimDeps {
  shopify: KeyShopifyAdapter;
  email: KeyEmailAdapter;
}

export type MiniClaimResult = { state: "emailed" | "made_not_emailed" | "not_made" | "skipped"; message: string };

/** A "making it now" marker older than this is treated as a crash and may be retried. */
const CLAIM_LOCK_STALE_MS = 2 * 60_000;
const lockAt = (v: string | null) => (v?.startsWith("pending:") ? Number(v.split(":")[1]) || 0 : null);

/**
 * An approved receipt's free mini, the new way: ONE $0 Shopify draft order
 * (the mini at 100% off, free shipping, tagged key-receipt-mini, noted with the
 * receipt and the creator) and ONE "claim it" email with its checkout link.
 * Shopify checkout collects the address. The draft order is never completed
 * here. Safe to call again (the Back Room's Retry): a receipt that already has
 * its draft order is not given another, and a sent email is not sent twice.
 * While Shopify is mocked no link is made and no email goes out.
 */
export async function sendMiniClaim(id: string, deps: MiniClaimDeps = { shopify: keyShopify(), email: keyEmail() }): Promise<MiniClaimResult> {
  const [row] = await db.select({ r: keyReceipts, vanity: keyMembers.vanity }).from(keyReceipts).innerJoin(keyMembers, eq(keyReceipts.memberId, keyMembers.id)).where(eq(keyReceipts.id, id)).limit(1);
  const r = row?.r;
  if (!r || r.status !== "approved" || !r.miniPick || !["to_ship", "invited"].includes(r.miniStatus) || miniRoute(r.shipTo) === "hand_ship") return { state: "skipped", message: "No claim link for this receipt." };

  let url = r.miniInvoiceUrl;
  if (!url) {
    // Take the slot first, so two taps never make two draft orders.
    const held = lockAt(r.miniDraftOrderId);
    if (r.miniDraftOrderId && (held === null || Date.now() - held < CLAIM_LOCK_STALE_MS)) return { state: "skipped", message: "The claim link is already being made." };
    const lock = `pending:${Date.now()}:${r.id}`;
    const [got] = await db
      .update(keyReceipts)
      .set({ miniDraftOrderId: lock })
      .where(and(eq(keyReceipts.id, r.id), r.miniDraftOrderId ? eq(keyReceipts.miniDraftOrderId, r.miniDraftOrderId) : isNull(keyReceipts.miniDraftOrderId)))
      .returning({ id: keyReceipts.id });
    if (!got) return { state: "skipped", message: "The claim link is already being made." };
    const variantId = KEY_CONFIG.receipts.miniVariants[r.miniPick] ?? null;
    const made = await deps.shopify.createMiniDraftOrder({ email: r.shopperEmail, mini: r.miniPick, variantId, receiptId: r.id, word: row.vanity ?? null });
    if (!made.ok || !made.ref || !made.invoiceUrl) {
      await db.update(keyReceipts).set({ miniDraftOrderId: null, miniNote: made.message }).where(and(eq(keyReceipts.id, r.id), eq(keyReceipts.miniDraftOrderId, lock)));
      return { state: "not_made", message: made.message };
    }
    await db
      .update(keyReceipts)
      .set({ miniDraftOrderId: made.ref, miniDraftOrderName: made.name, miniInvoiceUrl: made.invoiceUrl, miniStatus: "invited", miniNote: variantId ? null : `No Shopify variant saved for ${r.miniPick}: the draft order has a custom $0 line.` })
      .where(and(eq(keyReceipts.id, r.id), eq(keyReceipts.miniDraftOrderId, lock)));
    url = made.invoiceUrl;
  }

  if (r.miniEmailedAt) return { state: "emailed", message: "Already emailed." };
  const [claimed] = await db.update(keyReceipts).set({ miniEmailedAt: new Date() }).where(and(eq(keyReceipts.id, r.id), isNull(keyReceipts.miniEmailedAt))).returning({ id: keyReceipts.id });
  if (!claimed) return { state: "emailed", message: "Already emailed." };
  const sent = await deps.email.send(buildMiniClaimEmail({ to: r.shopperEmail, mini: r.miniPick, claimUrl: url }));
  if (!sent.sent) {
    const note = `Claim link made, email not sent: ${sent.reason}`;
    await db.update(keyReceipts).set({ miniEmailedAt: null, miniNote: note }).where(eq(keyReceipts.id, r.id));
    return { state: "made_not_emailed", message: note };
  }
  return { state: "emailed", message: "Claim link emailed." };
}

export async function rejectReceipt(id: string, reviewer: string, deps: Pick<MiniClaimDeps, "email"> = { email: keyEmail() }): Promise<void> {
  const [r] = await db
    .update(keyReceipts)
    .set({ status: "rejected", miniStatus: "none", dedupeKey: null, reviewedBy: reviewer, reviewedAt: new Date() })
    .where(and(eq(keyReceipts.id, id), eq(keyReceipts.status, "pending")))
    .returning({ email: keyReceipts.shopperEmail });
  // A short, kind note to the shopper. Off with KEY_EMAIL=off like every Key email.
  if (r?.email) await deps.email.send(buildReceiptRejectedEmail({ to: r.email })).catch(() => null);
}

export async function setMiniStatus(id: string, status: "to_ship" | "shipped" | "none"): Promise<void> {
  await db.update(keyReceipts).set({ miniStatus: status }).where(eq(keyReceipts.id, id));
}

export async function listReceipts(status: "pending" | "approved" | "rejected" | "duplicate") {
  const rows = await db
    .select({ r: keyReceipts, vanity: keyMembers.vanity, tiktokHandle: keyMembers.tiktokHandle, igHandle: keyMembers.igHandle, ultaReceiptRateBps: keyMembers.ultaReceiptRateBps, earnedCents: keyAttributedOrders.commissionCents, earnedOnCents: keyAttributedOrders.netCents })
    .from(keyReceipts)
    .innerJoin(keyMembers, eq(keyReceipts.memberId, keyMembers.id))
    .leftJoin(keyAttributedOrders, and(eq(keyAttributedOrders.source, "ulta_receipt"), eq(keyAttributedOrders.externalId, sql`${keyReceipts.id}::text`)))
    .where(eq(keyReceipts.status, status))
    .orderBy(desc(keyReceipts.createdAt))
    .limit(100);
  return rows.map((x) => {
    const net = x.r.totalCents ?? x.r.bottles * KEY_CONFIG.receipts.fallbackBottleNetCents;
    return {
      r: x.r,
      handle: handleOf(x),
      reasons: (x.r.reviewReasons ?? []) as ReviewReason[],
      /** What the creator earned when this receipt was approved (null until it is). Older receipts keep the rate they were approved at. */
      earnedCents: x.earnedCents ?? null,
      earnedOnCents: x.earnedOnCents ?? null,
      /** What the creator would earn if it were approved now, at their Ulta receipt rate today (their own rate if the team set one). */
      wouldEarnCents: memberCommissionCents(net, "ulta_receipt", x),
      wouldEarnRate: memberRate(x, "ulta_receipt"),
    };
  });
}

/** Approved minis still owed (hand-ship, or no claim link yet) and the claim links already made, newest first for the latter. */
export async function minisToShip() {
  return db
    .select()
    .from(keyReceipts)
    .where(and(eq(keyReceipts.status, "approved"), inArray(keyReceipts.miniStatus, ["to_ship", "invited"])))
    .orderBy(keyReceipts.createdAt)
    .limit(200);
}

export async function pendingReceiptCount(): Promise<number> {
  const [row] = await db.select({ c: sql<number>`count(*)` }).from(keyReceipts).where(eq(keyReceipts.status, "pending"));
  return n(row?.c);
}

/** Sales rows not yet in a payout — used by the payout preview. */
export async function unpaidCreditedRows() {
  return db
    .select({ id: keyAttributedOrders.id, memberId: keyAttributedOrders.memberId, commissionCents: keyAttributedOrders.commissionCents, netCents: keyAttributedOrders.netCents, orderedAt: keyAttributedOrders.orderedAt })
    .from(keyAttributedOrders)
    .where(and(eq(keyAttributedOrders.status, "credited"), isNull(keyAttributedOrders.payoutId)));
}
