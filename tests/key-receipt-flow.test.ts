/**
 * The new Ulta receipt flow: the shopper's one screen (photo + email + mini),
 * the laurelbathhouse.com receipt links, the $0 mini draft order and its
 * "claim it" email, and (against an in-memory Postgres) approval making
 * exactly one draft order and one email. Adapters are always fakes or mocks:
 * nothing leaves the machine.
 *
 * The database part uses PGlite when it is installed; without it those tests
 * are skipped, never failed.
 */
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { checkReceiptDrop, judgeReceipt, miniRoute, receiptPostNumber } from "../src/lib/key/receipts";
import { receiptDisplayLink, receiptHost, receiptLink, receiptPostLine, receiptSlug } from "../src/lib/key/vanity";
import { receiptPath } from "../src/lib/key/posts";
import { miniDraftOrderRequest, parseMiniDraftOrder } from "../src/lib/key/adapters/shopify";
import { buildMiniClaimEmail, buildReceiptRejectedEmail, MINI_CLAIM_SUBJECT } from "../src/lib/key/receipt-emails";
import { KEY_CONFIG } from "../src/lib/key/config";

/* ------------------------------------------------------- the shopper's form */

const photo = { size: 900_000, type: "image/jpeg" };

test("the shopper form takes a photo, an email and a mini, and nothing else", () => {
  assert.deepEqual(checkReceiptDrop({ photo, email: "  Shopper@Sample.com ", mini: "Rocket Man" }), { ok: true, email: "shopper@sample.com", mini: "Rocket Man" });
  assert.deepEqual(checkReceiptDrop({ photo: null, email: "a@b.co", mini: "Rocket Man" }), { ok: false, err: "photo" });
  assert.deepEqual(checkReceiptDrop({ photo: { size: 0, type: "image/jpeg" }, email: "a@b.co", mini: "Rocket Man" }), { ok: false, err: "photo" });
  assert.deepEqual(checkReceiptDrop({ photo: { size: 1000, type: "application/pdf" }, email: "a@b.co", mini: "Rocket Man" }), { ok: false, err: "photo" });
  assert.deepEqual(checkReceiptDrop({ photo: { size: KEY_CONFIG.receipts.maxUploadBytes + 1, type: "image/png" }, email: "a@b.co", mini: "Rocket Man" }), { ok: false, err: "photo" });
  assert.deepEqual(checkReceiptDrop({ photo, email: "not an email", mini: "Rocket Man" }), { ok: false, err: "email" });
  assert.deepEqual(checkReceiptDrop({ photo, email: null, mini: "Rocket Man" }), { ok: false, err: "email" });
  assert.deepEqual(checkReceiptDrop({ photo, email: "a@b.co", mini: "Some Other Scent" }), { ok: false, err: "mini" });
  assert.deepEqual(checkReceiptDrop({ photo, email: "a@b.co", mini: null }), { ok: false, err: "mini" });
  // Every configured mini is pickable.
  for (const m of KEY_CONFIG.receipts.minis) assert.equal(checkReceiptDrop({ photo, email: "a@b.co", mini: m }).ok, true);
});

test("the post number comes from the path (or the older ?p=)", () => {
  assert.equal(receiptPostNumber("3"), 3);
  assert.equal(receiptPostNumber("0"), null);
  assert.equal(receiptPostNumber("12345"), null);
  assert.equal(receiptPostNumber("3x"), null);
  assert.equal(receiptPostNumber(undefined), null);
});

test("an unsure or switched-off receipt reader sends the receipt to review, never auto-approve", () => {
  const ok = { dedupeKey: "1|2|2026-12-02", isDuplicate: false, totalCents: 4_000, bottles: 1, autoApproveMaxCents: 6_000 };
  assert.equal(judgeReceipt(ok).decision, "auto_approve");
  assert.deepEqual(judgeReceipt({ ...ok, ocrUnsure: true }), { decision: "review", reasons: ["ocr_unsure"], sendMini: true });
});

test("older receipts with an address are shipped by hand; new ones get a claim link", () => {
  assert.equal(miniRoute({ name: "A", address1: "1 Sample St", city: "Sample", zip: "90000" }), "hand_ship");
  assert.equal(miniRoute(null), "claim_link");
  assert.equal(miniRoute({ address1: "", city: "", zip: "" }), "claim_link");
});

/* -------------------------------------------------------------- the links */

test("receipt links are on laurelbathhouse.com, per creator and per post", () => {
  assert.equal(KEY_CONFIG.storefrontHost, "laurelbathhouse.com");
  assert.equal(receiptSlug("jules"), "r/jules");
  assert.equal(receiptSlug("jules", 3), "r/jules/3");
  assert.equal(receiptDisplayLink("jules"), "laurelbathhouse.com/r/jules");
  assert.equal(receiptLink("jules"), "https://laurelbathhouse.com/r/jules");
  assert.equal(receiptLink("jules", 3), "https://laurelbathhouse.com/r/jules/3");
  assert.equal(receiptPath("jules", 3), "/r/jules/3");
  assert.equal(receiptPostLine("jules"), "Bought it at Ulta? Snap your receipt → free mini 👉 laurelbathhouse.com/r/jules");
});

test("one switch falls back to the app's own host for receipt links", () => {
  assert.equal(KEY_CONFIG.receipts.useStorefrontLink, true);
  assert.equal(receiptHost(), "laurelbathhouse.com");
  const off = receiptHost({ useStorefrontLink: false, appHost: KEY_CONFIG.receipts.appHost });
  assert.equal(off, "lbh-cliff-notes.vercel.app");
  assert.equal(receiptLink("jules", 3, off), "https://lbh-cliff-notes.vercel.app/r/jules/3");
  assert.equal(receiptPostLine("jules", null, off), "Bought it at Ulta? Snap your receipt → free mini 👉 lbh-cliff-notes.vercel.app/r/jules");
});

/* ------------------------------------------------ the $0 mini draft order */

test("the mini draft order is $0: the mini at 100% off, free shipping, tagged and noted, no address", () => {
  const req = miniDraftOrderRequest({ email: "shopper@sample.com", mini: "Rocket Man", variantId: "gid://shopify/ProductVariant/1", receiptId: "r-1", word: "jules" });
  assert.match(req.query, /draftOrderCreate/);
  assert.match(req.query, /invoiceUrl/);
  assert.doesNotMatch(req.query, /draftOrderComplete/);
  const input = req.variables.input as Record<string, any>;
  assert.equal(input.email, "shopper@sample.com");
  assert.deepEqual(input.tags, ["the-key", "key-receipt-mini"]);
  assert.match(input.note, /receipt r-1/);
  assert.match(input.note, /creator \/jules/);
  assert.deepEqual(input.lineItems, [{ variantId: "gid://shopify/ProductVariant/1", quantity: 1, appliedDiscount: { title: "Free mini · Ulta receipt", value: 100, valueType: "PERCENTAGE" } }]);
  assert.deepEqual(input.shippingLine, { title: "Free shipping", priceWithCurrency: { amount: "0.00", currencyCode: "USD" } });
  assert.equal(input.shippingAddress, undefined);
  // No variant saved for a mini: a custom $0 line with its name.
  const custom = (miniDraftOrderRequest({ email: "a@b.co", mini: "Contact Sports", variantId: null, receiptId: "r-2", word: null }).variables.input as Record<string, any>).lineItems[0];
  assert.equal(custom.title, "Contact Sports mini");
  assert.deepEqual(custom.originalUnitPriceWithCurrency, { amount: "0.00", currencyCode: "USD" });
  assert.equal(custom.requiresShipping, true);
});

test("every mini variant is a Shopify variant GID or a marked gap", () => {
  for (const m of KEY_CONFIG.receipts.minis) {
    assert.ok(m in KEY_CONFIG.receipts.miniVariants, `${m} has an entry`);
    const v = KEY_CONFIG.receipts.miniVariants[m];
    assert.ok(v === null || /^gid:\/\/shopify\/ProductVariant\/\d+$/.test(v), `${m}: ${v}`);
  }
});

test("a draft order only counts when Shopify returns its checkout link", () => {
  assert.deepEqual(parseMiniDraftOrder({ data: { draftOrderCreate: { draftOrder: { id: "gid://shopify/DraftOrder/9", name: "#D9", invoiceUrl: "https://checkout.sample/inv" }, userErrors: [] } } }), { ok: true, id: "gid://shopify/DraftOrder/9", name: "#D9", invoiceUrl: "https://checkout.sample/inv", message: "ok" });
  assert.equal(parseMiniDraftOrder({ data: { draftOrderCreate: { draftOrder: { id: "gid://shopify/DraftOrder/9", name: "#D9" }, userErrors: [] } } }).ok, false);
  assert.equal(parseMiniDraftOrder({ data: { draftOrderCreate: { draftOrder: null, userErrors: [{ field: ["email"], message: "Email is invalid" }] } } }).message, "Email is invalid");
  assert.equal(parseMiniDraftOrder({ errors: [{ message: "Access denied" }] }).ok, false);
});

/* ------------------------------------------------------------- the emails */

test("the claim email carries the mini and the checkout link; the rejection email has no link", () => {
  const url = "https://checkout.sample/invoices/abc?x=1&y=2";
  const m = buildMiniClaimEmail({ to: "shopper@sample.com", mini: "Not Vanilla", claimUrl: url });
  assert.equal(m.subject, MINI_CLAIM_SUBJECT);
  assert.equal(m.subject, "Your free mini — claim it");
  assert.equal(m.to, "shopper@sample.com");
  assert.ok(m.text.includes(url));
  assert.ok(m.text.includes("Not Vanilla"));
  assert.ok(m.html.includes("https://checkout.sample/invoices/abc?x=1&amp;y=2"));
  assert.ok(m.html.includes("Claim my free mini"));
  const r = buildReceiptRejectedEmail({ to: "shopper@sample.com" });
  assert.doesNotMatch(r.text, /https?:\/\//);
  assert.ok(r.text.length < 500);
});

/* ------------------------------------------- approval → one draft, one email */

let pglite: { PGlite: new () => { exec(sql: string): Promise<unknown>; close(): Promise<void> } } | null = null;
try {
  pglite = require("@electric-sql/pglite");
} catch {
  pglite = null;
}
const skip = pglite ? false : "PGlite is not installed (npm install --no-save @electric-sql/pglite)";

let pg: { exec(sql: string): Promise<unknown>; close(): Promise<void> };
let db: any;
let s: typeof import("../src/db/schema");
let sales: typeof import("../src/lib/key/sales-service");
let adapters: typeof import("../src/lib/key/adapters");
let member: any;

before(async () => {
  if (!pglite) return;
  const { drizzle } = require("drizzle-orm/pglite");
  s = require("../src/db/schema");
  pg = new pglite.PGlite();
  db = drizzle(pg, { schema: s });
  const dir = path.join(__dirname, "..", "drizzle");
  for (const f of fs.readdirSync(dir).filter((x) => /^\d{4}_.*\.sql$/.test(x)).sort()) {
    for (const stmt of fs.readFileSync(path.join(dir, f), "utf8").split("--> statement-breakpoint")) if (stmt.trim()) await pg.exec(stmt);
  }
  const dbModule = require.resolve("../src/db/index.ts");
  require.cache[dbModule] = { id: dbModule, filename: dbModule, loaded: true, exports: { db, schema: s, ...s }, children: [], paths: [] } as unknown as NodeJS.Module;
  sales = require("../src/lib/key/sales-service");
  adapters = require("../src/lib/key/adapters");
  [member] = await db.insert(s.keyMembers).values({ clerkUserId: "t_jules", memberNo: 1, vanity: "jules", status: "active", tiktokHandle: "jules" }).returning();
});

after(async () => {
  if (pg) await pg.close();
});

/** Draft order numbers are unique across the whole file, like Shopify's. */
let draftNo = 0;

/** Fake Shopify + email that record what they were asked to do. */
function fakes() {
  const drafts: string[] = [];
  const emails: Array<{ to: string; subject: string; text: string }> = [];
  const shopify = {
    ...adapters.mockShopify,
    live: true,
    async createMiniDraftOrder(m: { receiptId: string; mini: string }) {
      drafts.push(`${m.receiptId}:${m.mini}`);
      const no = ++draftNo;
      return { ok: true, ref: `gid://shopify/DraftOrder/${no}`, name: `#D${no}`, invoiceUrl: `https://checkout.sample/invoices/${no}`, message: "ok", mock: false };
    },
  };
  const email = {
    live: true,
    async send(msg: { to: string; subject: string; text: string }) {
      emails.push(msg);
      return { sent: true as const, ref: `m-${emails.length}` };
    },
  };
  return { drafts, emails, deps: { shopify, email } };
}

let n = 0;
async function pendingReceipt(v: Record<string, unknown> = {}) {
  n++;
  const [r] = await db
    .insert(s.keyReceipts)
    .values({ memberId: member.id, imageUrl: "mock://r", receiptNumber: `R${n}`, storeNumber: "42", purchaseDate: "2026-12-02", totalCents: 3_800, bottles: 1, miniPick: "Rocket Man", miniStatus: "to_ship", shopperEmail: `shopper${n}@sample.com`, status: "pending", ...v })
    .returning();
  return r;
}

test("approving a receipt makes exactly one $0 draft order and sends one claim email", { skip }, async () => {
  const f = fakes();
  const r = await pendingReceipt();
  assert.equal(await sales.approveReceipt(r.id, "team", false, undefined, f.deps as any), true);
  assert.deepEqual(f.drafts, [`${r.id}:Rocket Man`]);
  assert.equal(f.emails.length, 1);
  assert.equal(f.emails[0].to, r.shopperEmail);
  assert.equal(f.emails[0].subject, "Your free mini — claim it");
  assert.ok(f.emails[0].text.includes("https://checkout.sample/invoices/1"));
  const [row] = await db.select().from(s.keyReceipts).where(require("drizzle-orm").eq(s.keyReceipts.id, r.id));
  assert.equal(row.miniStatus, "invited");
  assert.equal(row.miniDraftOrderId, "gid://shopify/DraftOrder/1");
  assert.equal(row.miniDraftOrderName, "#D1");
  assert.equal(row.miniInvoiceUrl, "https://checkout.sample/invoices/1");
  assert.ok(row.miniEmailedAt);
  // Approving again, or tapping Retry, never makes a second draft order or a second email.
  assert.equal(await sales.approveReceipt(r.id, "team", false, undefined, f.deps as any), false);
  assert.equal((await sales.sendMiniClaim(r.id, f.deps as any)).state, "emailed");
  assert.equal(f.drafts.length, 1);
  assert.equal(f.emails.length, 1);
  // The creator was credited once.
  const credited = await db.select().from(s.keyAttributedOrders).where(require("drizzle-orm").eq(s.keyAttributedOrders.receiptId, r.id));
  assert.equal(credited.length, 1);
});

test("the reviewer's bottles and amount are used when approving", { skip }, async () => {
  const f = fakes();
  const r = await pendingReceipt({ totalCents: null, bottles: 1 });
  await sales.approveReceipt(r.id, "team", false, { bottles: 2, totalCents: 7_600 }, f.deps as any);
  const { eq } = require("drizzle-orm");
  const [row] = await db.select().from(s.keyReceipts).where(eq(s.keyReceipts.id, r.id));
  assert.equal(row.bottles, 2);
  assert.equal(row.totalCents, 7_600);
  const [sale] = await db.select().from(s.keyAttributedOrders).where(eq(s.keyAttributedOrders.receiptId, r.id));
  assert.equal(sale.netCents, 7_600);
  assert.equal(sale.bottles, 2);
});

test("a failed email keeps the draft order and can be retried without a second draft", { skip }, async () => {
  const f = fakes();
  let fail = true;
  const email = { live: true, async send(msg: any) { if (fail) return { sent: false as const, reason: "Gmail is busy right now." }; f.emails.push(msg); return { sent: true as const, ref: "m" }; } };
  const r = await pendingReceipt();
  await sales.approveReceipt(r.id, "team", false, undefined, { shopify: f.deps.shopify, email } as any);
  const { eq } = require("drizzle-orm");
  let [row] = await db.select().from(s.keyReceipts).where(eq(s.keyReceipts.id, r.id));
  assert.equal(row.miniStatus, "invited");
  assert.equal(row.miniEmailedAt, null);
  assert.match(row.miniNote, /email not sent/);
  fail = false;
  assert.equal((await sales.sendMiniClaim(r.id, { shopify: f.deps.shopify, email } as any)).state, "emailed");
  assert.equal(f.drafts.length, 1);
  assert.equal(f.emails.length, 1);
  [row] = await db.select().from(s.keyReceipts).where(eq(s.keyReceipts.id, r.id));
  assert.ok(row.miniEmailedAt);
});

test("while Shopify is mocked no claim link is made and no email goes out", { skip }, async () => {
  const before = adapters.mockShopifyLog.length;
  const outbox = adapters.mockKeyEmailOutbox.length;
  const r = await pendingReceipt();
  await sales.approveReceipt(r.id, "team"); // default adapters: the mocks under NODE_ENV=test
  const { eq } = require("drizzle-orm");
  const [row] = await db.select().from(s.keyReceipts).where(eq(s.keyReceipts.id, r.id));
  assert.equal(row.status, "approved");
  assert.equal(row.miniStatus, "to_ship");
  assert.equal(row.miniDraftOrderId, null);
  assert.equal(row.miniInvoiceUrl, null);
  assert.match(row.miniNote, /Mock/);
  assert.equal(adapters.mockShopifyLog.slice(before).filter((x) => x.op === "createMiniDraftOrder").length, 1);
  assert.equal(adapters.mockKeyEmailOutbox.length, outbox);
});

test("older receipts with an address keep the hand-ship path; no-mini receipts get nothing", { skip }, async () => {
  const f = fakes();
  const old = await pendingReceipt({ shipTo: { name: "A B", address1: "1 Sample St", city: "Sample", province: "CA", zip: "90000" } });
  await sales.approveReceipt(old.id, "team", false, undefined, f.deps as any);
  const none = await pendingReceipt({ miniStatus: "none" });
  await sales.approveReceipt(none.id, "team", false, undefined, f.deps as any);
  assert.equal(f.drafts.length, 0);
  assert.equal(f.emails.length, 0);
  const { eq } = require("drizzle-orm");
  const [row] = await db.select().from(s.keyReceipts).where(eq(s.keyReceipts.id, old.id));
  assert.equal(row.miniStatus, "to_ship");
});

test("rejecting sends one short, kind email; rejecting again sends nothing", { skip }, async () => {
  const f = fakes();
  const r = await pendingReceipt();
  await sales.rejectReceipt(r.id, "team", f.deps as any);
  await sales.rejectReceipt(r.id, "team", f.deps as any);
  assert.equal(f.emails.length, 1);
  assert.equal(f.emails[0].subject, "About your Ulta receipt");
  assert.equal(f.drafts.length, 0);
});

test("a receipt the reader was unsure of waits for review, with no address asked", { skip }, async () => {
  const res = await sales.submitReceipt({ member, postNumber: null, imageUrl: "mock://x", receiptNumber: "Z1", storeNumber: "7", purchaseDate: "2026-12-01", totalCents: 3_800, bottles: 1, ocrSawNoLbhItem: false, ocrUnsure: true, miniPick: "E-Mochi", shopperEmail: "unsure@sample.com", ocr: {} });
  assert.deepEqual(res, { status: "pending", sendMini: true });
  const { eq } = require("drizzle-orm");
  const [row] = await db.select().from(s.keyReceipts).where(eq(s.keyReceipts.shopperEmail, "unsure@sample.com"));
  assert.deepEqual(row.reviewReasons, ["ocr_unsure"]);
  assert.equal(row.shipTo, null);
  assert.equal(row.addressKey, null);
});
