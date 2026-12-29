/**
 * Back Room → Members & Keys → Change code (Dec 29 2026), against a real (in-memory) Postgres: a
 * creator who is already in gets a new word + code; their old code, old link, per-post codes, old
 * receipt link and past sales all keep crediting them; nobody else can take the old word; and a
 * taken, reserved or clashing word, or a discount someone else made in Shopify, changes nothing.
 *
 * Uses PGlite when it is installed; without it these tests are skipped, never failed. Shopify is the
 * mock adapter; nothing leaves the machine. Every person and code is invented.
 */
import { before, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

(process.env as Record<string, string>).NODE_ENV = "test";
process.env.KEY_MOCK = "1";

let pglite: { PGlite: new () => { exec(sql: string): Promise<unknown>; close(): Promise<void> } } | null = null;
try {
  pglite = require("@electric-sql/pglite");
} catch {
  pglite = null;
}
const skip = pglite ? false : "PGlite is not installed (npm install --no-save @electric-sql/pglite)";

let db: any;
let s: typeof import("../src/db/schema");
let svc: typeof import("../src/lib/key/service");
let sales: typeof import("../src/lib/key/sales-service");
let change: typeof import("../src/lib/key/change-word-service");
let shop: typeof import("../src/lib/key/adapters/shopify");
let store: typeof import("../src/lib/key/prebuilt-store");
let eq: (a: unknown, b: unknown) => any;

function fakeModule(file: string, exports: Record<string, unknown>) {
  require.cache[file] = { id: file, filename: file, loaded: true, exports, children: [], paths: [] } as unknown as NodeJS.Module;
}

before(async () => {
  if (!pglite) return;
  const { drizzle } = require("drizzle-orm/pglite");
  eq = require("drizzle-orm").eq;
  s = require("../src/db/schema");
  const pg = new pglite.PGlite();
  db = drizzle(pg, { schema: s });
  const dir = path.join(__dirname, "..", "drizzle");
  for (const f of fs.readdirSync(dir).filter((x) => /^\d{4}_.*\.sql$/.test(x)).sort()) {
    for (const stmt of fs.readFileSync(path.join(dir, f), "utf8").split("--> statement-breakpoint")) if (stmt.trim()) await pg.exec(stmt);
  }
  fakeModule(require.resolve("../src/db/index.ts"), { db, schema: s, ...s });
  fakeModule(require.resolve("next/server"), { after: (fn: () => unknown) => void fn });
  svc = require("../src/lib/key/service");
  sales = require("../src/lib/key/sales-service");
  change = require("../src/lib/key/change-word-service");
  shop = require("../src/lib/key/adapters/shopify");
  store = require("../src/lib/key/prebuilt-store");
});

let no = 0;
async function creator(word: string, status = "active") {
  const [m] = await db.insert(s.keyMembers).values({ memberNo: ++no, name: word, email: `${word}@example.com`, tiktokHandle: `${word}.tt`, status: "onboarding" }).returning();
  assert.equal((await svc.claimVanity(m, word)).ok, true);
  await db.update(s.keyMembers).set({ status }).where(eq(s.keyMembers.id, m.id));
  return get(m.id);
}
const get = async (id: string) => (await svc.getMemberById(id))!;
const saleOf = async (id: string) => (await db.select().from(s.keyAttributedOrders).where(eq(s.keyAttributedOrders.externalId, id)))[0];
let orderNo = 9000;
async function order(v: { code?: string; link?: string }) {
  const id = String(++orderNo);
  const res = await sales.attributeShopifyOrder({
    id,
    name: `#${id}`,
    created_at: new Date().toISOString(),
    financial_status: "paid",
    subtotal_price: "78.00",
    total_price: "78.00",
    currency: "USD",
    discount_codes: v.code ? [{ code: v.code }] : [],
    note_attributes: v.link ? [{ name: "lbh_key", value: v.link }] : [],
    line_items: [{ quantity: 1, price: "78.00", title: "E-Mochi", sku: "X" }],
  } as never);
  return { res, sale: await saleOf(id) };
}

test("new code: the new and the old code and link, the per-post code and past sales all still credit her", { skip }, async () => {
  const m = await creator("longwordforlena");
  const post = await svc.getOrCreateDraftPost(m);
  const past = await order({ code: "LONGWORDFORLENA" });
  assert.equal(past.res.status, "recorded");
  const offBefore = shop.mockShopifyLog.filter((l) => /deactivate/i.test(l.op)).length;

  const res = await change.changeMemberWord(m.id, "  Lena ", "david@example.com");
  assert.equal(res.ok, true, res.message);
  assert.deepEqual([res.word, res.code], ["lena", "LENA"]);
  assert.match(res.message, /old link \/longwordforlena and its code still work and still pay them/);
  const now = await get(m.id);
  assert.equal(now.vanity, "lena");
  assert.equal((await svc.mainLink(now))?.code, "LENA");
  assert.equal(shop.mockShopifyLog.filter((l) => /deactivate/i.test(l.op)).length, offBefore, "nothing was switched off in Shopify");
  assert.equal((await svc.resolveSlug("lena"))?.code, "LENA");
  assert.equal((await svc.resolveSlug("longwordforlena"))?.code, "LONGWORDFORLENA", "the storefront still opens the old link with its own code");
  assert.equal((await svc.resolveSlug("longwordforlena/1"))?.code, "LONGWORDFORLENA1");

  for (const v of [{ code: "LENA" }, { link: "lena" }, { code: "LONGWORDFORLENA" }, { link: "longwordforlena" }, { code: "LONGWORDFORLENA1" }, { link: "longwordforlena/1" }]) {
    const { res: r, sale } = await order(v);
    assert.equal(r.status, "recorded", JSON.stringify(v));
    assert.equal(sale.memberId, m.id);
    assert.equal(sale.commissionCents, past.sale.commissionCents, "the same pay either way");
    if (JSON.stringify(v).includes("1\"")) assert.equal(sale.postId, post.id, "the post keeps its sales");
  }
  const old = await saleOf(past.sale.externalId);
  assert.deepEqual([old.memberId, old.code, old.status, old.commissionCents], [m.id, "LONGWORDFORLENA", "credited", past.sale.commissionCents]);

  // Receipts: the old /r/ link in old posts still opens her page.
  assert.equal((await svc.getMemberByWord("longwordforlena"))?.id, m.id);
  assert.equal((await svc.getMemberByWord("lena"))?.id, m.id);
  assert.equal(await svc.getMemberByWord("nobodyhere"), null);
  assert.deepEqual((await change.earlierWords()).get(m.id), ["longwordforlena"]);

  const [log] = await db.select().from(s.events).where(eq(s.events.type, "key.member.word_changed"));
  assert.deepEqual([log.payload.from, log.payload.to, log.payload.by], ["longwordforlena", "lena", "david@example.com"]);
});

test("the next post uses the new word, and keeps counting up", { skip }, async () => {
  const m = await creator("noraold");
  const first = await svc.getOrCreateDraftPost(m);
  await db.update(s.keyPosts).set({ status: "submitted" }).where(eq(s.keyPosts.id, first.id));
  assert.equal((await change.changeMemberWord(m.id, "nora", "t")).ok, true);
  const second = await svc.getOrCreateDraftPost(await get(m.id));
  assert.equal((await svc.getPostLink(second))?.code, "NORA2");
  assert.equal((await svc.getPostLink(first))?.slug, "noraold/1");
});

test("the old word can't go to anyone else, and she can go back to it", { skip }, async () => {
  const m = await creator("avaone");
  const other = await creator("bella");
  assert.equal((await change.changeMemberWord(m.id, "avatwo", "t")).ok, true);
  assert.equal((await change.changeMemberWord(other.id, "avaone", "t")).ok, false);
  assert.ok(await store.prebuiltStore.wordOwner("avaone", "x@example.com"));
  const back = await change.changeMemberWord(m.id, "avaone", "t");
  assert.equal(back.ok, true, back.message);
  assert.equal((await svc.mainLink(await get(m.id)))?.code, "AVAONE");
  assert.deepEqual((await change.earlierWords()).get(m.id), ["avatwo"]);
  assert.equal((await order({ code: "AVATWO" })).sale.memberId, m.id);
});

test("a code she carried over stays hers, and its link word stays set aside", { skip }, async () => {
  const [row] = await db.insert(s.keyMembers).values({ memberNo: ++no, name: "Cleo", email: "cleo@example.com", vanity: "cleoglow", status: "active" }).returning();
  await svc.issueLink({ memberId: row.id, slug: "cleoglow", code: "GLOW25", postNumber: null, carried: { from: "simple_affiliate", discountId: null, percentBps: null } });
  assert.match((await change.changeMemberWord(row.id, "glow", "t")).message, /run into their code GLOW25/);
  assert.equal((await change.changeMemberWord(row.id, "cleo", "t")).ok, true);
  assert.equal((await order({ code: "GLOW25" })).sale.memberId, row.id);
  assert.equal((await svc.resolveSlug("cleoglow"))?.code, "GLOW25");
  const other = await creator("dina");
  assert.equal(await svc.wordTaken("cleoglow", other.id), true);
});

test("words that can't be used change nothing", { skip }, async () => {
  const m = await creator("faye");
  await creator("gwen");
  const links = async () => (await svc.memberLinks(m.id)).length;
  const count = await links();
  for (const w of ["gwen", "ab", "faye2", "key", "collections", "faye"]) assert.equal((await change.changeMemberWord(m.id, w, "t")).ok, false, w);
  const theirs = async () => ({ ok: true, id: "gid://shopify/DiscountCodeNode/1", title: "Summer sale", message: "" });
  assert.match((await change.changeMemberWord(m.id, "fayeb", "t", { findDiscount: theirs })).message, /different discount called FAYEB/);
  const down = async () => ({ ok: false, id: null, title: null, message: "timeout" });
  assert.match((await change.changeMemberWord(m.id, "fayeb", "t", { findDiscount: down })).message, /Couldn't check/);
  assert.equal((await get(m.id)).vanity, "faye");
  assert.equal(await links(), count);
});

test("a code the team switched off stays off", { skip }, async () => {
  const m = await creator("hopeold");
  await change.changeMemberWord(m.id, "hope", "t");
  const old = (await svc.memberLinks(m.id)).find((l) => l.code === "HOPEOLD")!;
  assert.equal((await svc.disableCode(old.id)).ok, true);
  assert.equal((await change.earlierWords()).has(m.id), false);
  assert.match((await change.changeMemberWord(m.id, "hopeold", "t")).message, /switched off/);
  assert.equal((await get(m.id)).vanity, "hope");
});

test("two taps at once change it once; Shopify failing keeps the new code and says so", { skip }, async () => {
  const m = await creator("irisold");
  const both = await Promise.all([change.changeMemberWord(m.id, "iris", "t"), change.changeMemberWord(m.id, "iris", "t")]);
  assert.equal(both.filter((r) => r.ok).length, 1);
  assert.equal((await svc.memberLinks(m.id)).filter((l) => l.code === "IRIS").length, 1);

  const real = shop.mockShopify.createDiscountCode;
  shop.mockShopify.createDiscountCode = async () => ({ ok: false, ref: null, message: "down", mock: true }) as never;
  try {
    const res = await change.changeMemberWord(m.id, "irisb", "t");
    assert.equal(res.ok, true);
    assert.match(res.message, /isn't in Shopify yet.*Make codes real/);
  } finally {
    shop.mockShopify.createDiscountCode = real;
  }
});

test("only a member who is in: signing up picks their own, removed is refused, paused is fine, and members still can't do it themselves", { skip }, async () => {
  const signing = await creator("junoold", "onboarding");
  assert.match((await change.changeMemberWord(signing.id, "juno", "t")).message, /still signing up/);
  const gone = await creator("kiraold", "removed");
  assert.match((await change.changeMemberWord(gone.id, "kira", "t")).message, /removed/);
  const paused = await creator("liviold", "paused");
  assert.equal((await change.changeMemberWord(paused.id, "livi", "t")).ok, true);
  assert.equal((await svc.claimVanity(await get(paused.id), "livib")).ok, false);
});

test("a post's screen shows the word its link was made with", () => {
  const { wordOfSlug } = require("../src/lib/key/vanity") as typeof import("../src/lib/key/vanity");
  assert.equal(wordOfSlug("noraold/1", "nora"), "noraold");
  assert.equal(wordOfSlug("nora", "x"), "nora");
  assert.equal(wordOfSlug(null, "nora"), "nora");
});
