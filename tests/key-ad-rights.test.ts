import { before, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { addMonths, adRightsFileUrl, adRightsTerms, parseAdRightsPrice } from "../src/lib/key/ad-rights";

test("prices, file links, dates and terms", () => {
  assert.equal(parseAdRightsPrice("100"), 10_000);
  assert.equal(parseAdRightsPrice("$87.5"), 8_750);
  for (const bad of ["", "0", "-5", "abc", "5001", "1,000", null]) assert.equal(parseAdRightsPrice(bad), null, String(bad));
  assert.ok(adRightsFileUrl("https://drive.google.com/file/d/abc/view"));
  for (const bad of ["", "http://x.com/a", "javascript:alert(1)", "https://a:b@x.com/", "nope"]) assert.equal(adRightsFileUrl(bad), null, bad);
  assert.equal(addMonths(new Date("2027-01-31T12:00:00Z"), 1).toISOString().slice(0, 10), "2027-02-28");
  assert.equal(addMonths(new Date("2026-12-27T12:00:00Z"), 12).toISOString().slice(0, 10), "2027-12-27");
  const terms = adRightsTerms(10_000, 12).join(" ");
  for (const must of ["$100 once", "12 months", "You keep ownership", "one video only"]) assert.ok(terms.includes(must), must);
});

let pglite: any = null;
try {
  pglite = require("@electric-sql/pglite");
} catch {}
const skip = pglite ? false : "PGlite is not installed (npm install --no-save @electric-sql/pglite)";
let db: any, s: any, ar: any, pay: any, svc: any, inst: any, posts: any, eq: any, me: string, other: string, post: string;

before(async () => {
  if (!pglite) return;
  eq = require("drizzle-orm").eq;
  s = require("../src/db/schema");
  const pg = new pglite.PGlite();
  db = require("drizzle-orm/pglite").drizzle(pg, { schema: s });
  const dir = path.join(__dirname, "..", "drizzle");
  for (const f of fs.readdirSync(dir).filter((x) => /^\d{4}_.*\.sql$/.test(x)).sort()) for (const q of fs.readFileSync(path.join(dir, f), "utf8").split("--> statement-breakpoint")) if (q.trim()) await pg.exec(q);
  for (const q of fs.readFileSync(path.join(dir, "0024_key_ad_rights.sql"), "utf8").split("--> statement-breakpoint")) await pg.exec(q); // safe to run twice
  const m = require.resolve("../src/db/index.ts");
  require.cache[m] = { id: m, filename: m, loaded: true, exports: { db, schema: s, ...s }, children: [], paths: [] } as unknown as NodeJS.Module;
  ar = require("../src/lib/key/ad-rights-service");
  pay = require("../src/lib/key/payout-service");
  svc = require("../src/lib/key/service");
  inst = require("../src/lib/key/instore-service");
  posts = require("../src/lib/key/posts-service");
  const mk = async (no: number, v: string) => (await db.insert(s.keyMembers).values({ clerkUserId: `t_${v}`, memberNo: no, vanity: v, status: "active", tiktokHandle: v, email: `${v}@example.com`, payoutMethod: "paypal", payoutHandle: `${v}@example.com` }).returning())[0].id;
  me = await mk(1, "seth");
  other = await mk(2, "bunny");
  post = (await db.insert(s.keyPosts).values({ memberId: me, postNumber: 1, tiktokUrl: "https://www.tiktok.com/@seth/video/1", tiktokLocked: true, status: "submitted", submittedAt: new Date() }).returning())[0].id;
});

const ledger = () => db.select().from(s.keyAttributedOrders).where(eq(s.keyAttributedOrders.source, "ad_rights"));
const current = async () => (await db.select().from(s.keyAdRights)).sort((a: any, b: any) => +b.createdAt - +a.createdAt)[0];

test("offer → accept → new file → confirm: paid once, no bottles, in the next batch", { skip }, async () => {
  assert.equal((await ar.offerAdRights(post, "0", "david")).ok, false);
  assert.equal((await ar.offerAdRights(post, "100", "david")).ok, true);
  assert.equal((await ar.offerAdRights(post, "100", "david")).ok, false, "one open offer per post");
  assert.equal(await ar.adRightsWaitingOnMember(me), 1);
  const o = await current();
  const file = "https://drive.google.com/file/d/abc";
  assert.equal((await ar.confirmAdRights(o.id, "david")).ok, false, "not before they accept");
  assert.equal((await ar.acceptAdRights(other, o.id, true, file)).ok, false, "only the creator herself");
  assert.equal((await ar.acceptAdRights(me, o.id, false, file)).ok, false, "must tick the box");
  assert.equal((await ar.acceptAdRights(me, o.id, true, "nope")).ok, false, "must send a file");
  assert.equal((await ar.acceptAdRights(me, o.id, true, file)).ok, true);
  assert.equal((await ar.withdrawAdRights(o.id)).ok, false, "can't take it back once accepted");
  assert.equal((await ar.declineAdRights(me, o.id)).ok, false);
  assert.equal((await ledger()).length, 0, "no money before David checks the file");
  assert.equal((await ar.askForNewFile(o.id, "It has a watermark")).ok, true);
  assert.equal((await ar.confirmAdRights(o.id, "david")).ok, false, "no file, no deal");
  assert.equal((await ar.acceptAdRights(me, o.id, false, file)).ok, true, "a new file, no second tick needed");
  const again = await Promise.all([ar.confirmAdRights(o.id, "david"), ar.confirmAdRights(o.id, "david")]);
  assert.ok(again.some((r) => r.ok));
  await ar.confirmAdRights(o.id, "david");
  const rows = await ledger();
  assert.equal(rows.length, 1);
  assert.deepEqual([rows[0].commissionCents, rows[0].netCents, rows[0].bottles, rows[0].postId], [10_000, 0, 0, post]);
  const done = await current();
  assert.equal(done.status, "bought");
  assert.ok(done.terms.includes("$100"));
  assert.equal((await ar.offerAdRights(post, "50", "david")).ok, false, "already owned");
  const batch = await pay.payoutPreview();
  assert.equal(batch.length, 1);
  assert.equal(batch[0].cashCents, 10_000);
  const split = await inst.earningsBreakdown(batch[0].orderIds);
  assert.deepEqual([split.rightsCents, split.linkCents, split.rightsByMember.get(me)], [10_000, 0, 10_000]);
  assert.equal((await svc.memberEarnings(me)).totalCents, 10_000);
  const list = await posts.listMemberPostRows(me, { tab: "all", sort: "new" });
  assert.equal(list.rows[0].split.rightsCents, 10_000);
  assert.equal((await ar.listAdRights())[0].ledgerId, rows[0].id);
});

test("after the rights run out it can be offered again; no and take-back add nothing", { skip }, async () => {
  const later = new Date(Date.now() + 400 * 86_400_000);
  assert.equal((await ar.adRightsTaken([post])).has(post), true);
  assert.equal((await ar.adRightsTaken([post], later)).has(post), false);
  assert.equal((await ar.offerAdRights(post, "150", "david", later)).ok, true);
  assert.equal((await ar.declineAdRights(me, (await current()).id)).ok, true);
  assert.equal((await ar.offerAdRights(post, "150", "david", later)).ok, true);
  assert.equal((await ar.withdrawAdRights((await current()).id)).ok, true);
  assert.equal((await ledger()).length, 1);
});
