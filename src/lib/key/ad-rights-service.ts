/**
 * The Key — ad rights (server only). Rules live in ad-rights.ts.
 *
 * Neon HTTP has no interactive transactions, so every step is one guarded
 * statement: an offer is an INSERT … ON CONFLICT DO NOTHING against "one open
 * offer per post", each decision is an UPDATE … WHERE status = <expected>, and
 * the money is an INSERT … ON CONFLICT DO NOTHING keyed by the offer id.
 * Nothing is paid from here.
 */
import { and, desc, eq, gt, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { keyAdRights, keyAttributedOrders, keyMembers, keyPosts } from "@/db/schema";
import { AD_RIGHTS_SOURCE, addMonths, adRightsFileUrl, adRightsLedgerRow, adRightsPrice, adRightsTerms, parseAdRightsPrice } from "./ad-rights";
import { KEY_CONFIG } from "./config";
import { handleOf } from "./service";

export type KeyAdRight = typeof keyAdRights.$inferSelect;
type Result = { ok: boolean; message: string };

const isId = (v: string | null | undefined): v is string => Boolean(v && /^[0-9a-f-]{36}$/i.test(v));
const no = (message: string): Result => ({ ok: false, message });

/* --------------------------------------------------------------- the admin */

/** David offers a price for one post's video. */
export async function offerAdRights(postId: string | null, price: string | null, by: string, now = new Date()): Promise<Result> {
  if (!isId(postId)) return no("Missing post.");
  const cents = parseAdRightsPrice(price);
  const c = KEY_CONFIG.adRights;
  if (cents === null) return no(`Enter a price from ${adRightsPrice(c.minCents)} to ${adRightsPrice(c.maxCents)}.`);
  const [row] = await db.select({ p: keyPosts, m: keyMembers }).from(keyPosts).innerJoin(keyMembers, eq(keyPosts.memberId, keyMembers.id)).where(eq(keyPosts.id, postId)).limit(1);
  if (!row) return no("That post was not found.");
  if (!row.p.tiktokLocked && !row.p.igLocked) return no("That post has no link yet, so there is no video to buy.");
  const [owned] = await db.select({ endsAt: keyAdRights.endsAt }).from(keyAdRights).where(and(eq(keyAdRights.postId, postId), eq(keyAdRights.status, "bought"), gt(keyAdRights.endsAt, now))).limit(1);
  if (owned) return no("You already have the ad rights to that video.");
  const made = await db
    .insert(keyAdRights)
    .values({ memberId: row.p.memberId, postId, priceCents: cents, months: c.months, terms: adRightsTerms(cents, c.months).join("\n"), offeredBy: by })
    .onConflictDoNothing()
    .returning({ id: keyAdRights.id });
  if (!made.length) return no("There is already an open offer on that video.");
  return { ok: true, message: `Offered ${handleOf({ tiktokHandle: row.m.tiktokHandle, igHandle: row.m.igHandle, vanity: row.m.vanity })} ${adRightsPrice(cents)} for ad rights. They'll see it in The Key.` };
}

/** Take back an offer the creator has not accepted yet. */
export async function withdrawAdRights(id: string | null, now = new Date()): Promise<Result> {
  if (!isId(id)) return no("Missing offer.");
  const [row] = await db.update(keyAdRights).set({ status: "withdrawn", closedAt: now }).where(and(eq(keyAdRights.id, id), eq(keyAdRights.status, "offered"))).returning({ id: keyAdRights.id });
  return row ? { ok: true, message: "Offer taken back." } : no("They already answered that offer.");
}

/** The file doesn't work: ask the creator for another link. The deal stands and nothing is added yet. */
export async function askForNewFile(id: string | null, note: string | null): Promise<Result> {
  if (!isId(id)) return no("Missing offer.");
  const why = (note ?? "").replace(/\s+/g, " ").trim().slice(0, 300);
  if (!why) return no("Say what's wrong with the file. The creator sees it.");
  const [row] = await db.update(keyAdRights).set({ fileUrl: null, fileNote: why }).where(and(eq(keyAdRights.id, id), eq(keyAdRights.status, "accepted"))).returning({ id: keyAdRights.id });
  return row ? { ok: true, message: "Asked them for a new file." } : no("That offer isn't waiting on you.");
}

/** The file is good: the rights start and the price joins the creator's earnings. Pressing twice adds it once. */
export async function confirmAdRights(id: string | null, by: string, now = new Date()): Promise<Result> {
  if (!isId(id)) return no("Missing offer.");
  const [offer] = await db.select().from(keyAdRights).where(eq(keyAdRights.id, id)).limit(1);
  if (!offer) return no("That offer was not found.");
  let [row] = await db
    .update(keyAdRights)
    .set({ status: "bought", confirmedBy: by, startsAt: now, endsAt: addMonths(now, offer.months) })
    .where(and(eq(keyAdRights.id, id), eq(keyAdRights.status, "accepted"), sql`${keyAdRights.fileUrl} is not null`))
    .returning();
  if (!row) {
    if (offer.status === "accepted") return no("They haven't sent a file yet.");
    if (offer.status !== "bought") return no("They haven't accepted that offer.");
    row = offer; // pressed twice, or the money line was missed the first time: make sure it exists
  }
  await db
    .insert(keyAttributedOrders)
    .values(adRightsLedgerRow({ offerId: row.id, memberId: row.memberId, postId: row.postId, priceCents: row.priceCents, by: row.confirmedBy ?? by, at: row.startsAt ?? now }))
    .onConflictDoNothing();
  return { ok: true, message: `Ad rights bought. ${adRightsPrice(row.priceCents)} added to their earnings. It goes out with the next payout batch you sign off.` };
}

/** Back Room: offers waiting on David first, then waiting on the creator, then the rest. */
export async function listAdRights() {
  const rows = await db
    .select({ r: keyAdRights, tiktokHandle: keyMembers.tiktokHandle, igHandle: keyMembers.igHandle, vanity: keyMembers.vanity, memberNo: keyMembers.memberNo, postNumber: keyPosts.postNumber, tiktokUrl: keyPosts.tiktokUrl, igUrl: keyPosts.igUrl, payoutId: keyAttributedOrders.payoutId, ledgerId: keyAttributedOrders.id })
    .from(keyAdRights)
    .innerJoin(keyMembers, eq(keyAdRights.memberId, keyMembers.id))
    .innerJoin(keyPosts, eq(keyAdRights.postId, keyPosts.id))
    .leftJoin(keyAttributedOrders, and(eq(keyAttributedOrders.source, AD_RIGHTS_SOURCE), eq(keyAttributedOrders.externalId, sql`${keyAdRights.id}::text`)))
    .orderBy(sql`case ${keyAdRights.status} when 'accepted' then 0 when 'offered' then 1 when 'bought' then 2 else 3 end`, desc(keyAdRights.createdAt))
    .limit(100);
  return rows.map((x) => ({ ...x, handle: handleOf(x) }));
}

/** Post ids that can't take a new offer: one is open, or the rights are still running. */
export async function adRightsTaken(postIds: string[], now = new Date()): Promise<Set<string>> {
  if (!postIds.length) return new Set();
  const rows = await db.select({ postId: keyAdRights.postId, status: keyAdRights.status, endsAt: keyAdRights.endsAt }).from(keyAdRights).where(and(inArray(keyAdRights.postId, postIds), inArray(keyAdRights.status, ["offered", "accepted", "bought"])));
  return new Set(rows.filter((r) => r.status !== "bought" || (r.endsAt && r.endsAt > now)).map((r) => r.postId));
}

/* ------------------------------------------------------------- the creator */

/** This creator's offers that are open or bought, newest first. */
export async function memberAdRights(memberId: string) {
  return db
    .select({ r: keyAdRights, postNumber: keyPosts.postNumber })
    .from(keyAdRights)
    .innerJoin(keyPosts, eq(keyAdRights.postId, keyPosts.id))
    .where(and(eq(keyAdRights.memberId, memberId), inArray(keyAdRights.status, ["offered", "accepted", "bought"])))
    .orderBy(desc(keyAdRights.createdAt));
}

/** How many offers need something from this creator: an answer, or a new file. */
export async function adRightsWaitingOnMember(memberId: string): Promise<number> {
  const rows = await memberAdRights(memberId);
  return rows.filter(({ r }) => r.status === "offered" || (r.status === "accepted" && !r.fileUrl)).length;
}

/** The creator says yes (ticked box + file link), or sends a new file after David asked for one. */
export async function acceptAdRights(memberId: string, id: string | null, agreed: boolean, file: string | null, now = new Date()): Promise<Result> {
  if (!isId(id)) return no("Missing offer.");
  const url = adRightsFileUrl(file);
  const [offer] = await db.select().from(keyAdRights).where(and(eq(keyAdRights.id, id), eq(keyAdRights.memberId, memberId))).limit(1);
  if (!offer) return no("We couldn't find that offer.");
  if (offer.status === "offered" && !agreed) return no("Tick the box to agree to the terms.");
  if (!url) return no("Paste a link to the video file, starting with https://");
  const from = offer.status === "accepted" && !offer.fileUrl ? "accepted" : "offered";
  const [row] = await db
    .update(keyAdRights)
    .set({ status: "accepted", fileUrl: url, fileNote: null, acceptedAt: offer.acceptedAt ?? now })
    .where(and(eq(keyAdRights.id, id), eq(keyAdRights.memberId, memberId), eq(keyAdRights.status, from)))
    .returning({ id: keyAdRights.id });
  return row ? { ok: true, message: "Sent. We'll check the file, then add the money to your earnings." } : no("That offer is no longer open.");
}

/** The creator says no. Nothing else changes for them. */
export async function declineAdRights(memberId: string, id: string | null, now = new Date()): Promise<Result> {
  if (!isId(id)) return no("Missing offer.");
  const [row] = await db.update(keyAdRights).set({ status: "declined", closedAt: now }).where(and(eq(keyAdRights.id, id), eq(keyAdRights.memberId, memberId), eq(keyAdRights.status, "offered"))).returning({ id: keyAdRights.id });
  return row ? { ok: true, message: "No problem. The offer is closed, and nothing else changes." } : no("That offer is no longer open.");
}
