/**
 * The free scent's Shopify draft order, made automatically after the pick (Dec 11 2026), against a
 * real (in-memory) Postgres: one draft per request whatever is tapped at once (double tap, the
 * automatic draft and the Ship list button); a mock or failed create leaves the button; a scent
 * change or a new My Card address on a request that already has a draft UPDATES that draft (never
 * a second one); an update Shopify refuses leaves a clear note on the row. VIP boxes stay manual.
 *
 * Uses PGlite when it is installed; without it these tests are skipped, never failed. Shopify is the
 * mock adapter (NODE_ENV=test), with a method swapped for a fake where a test needs Shopify to answer
 * "made" or "updated". Nothing leaves the machine. Every person, address and id is invented.
 */
import { before, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

(process.env as Record<string, string>).NODE_ENV = "test";
process.env.KEY_MOCK = "1";

type Schema = typeof import("../src/db/schema");
type Svc = typeof import("../src/lib/key/service");
type Shopify = typeof import("../src/lib/key/adapters/shopify");

let pglite: { PGlite: new () => { exec(sql: string): Promise<unknown>; close(): Promise<void> } } | null = null;
try {
  pglite = require("@electric-sql/pglite");
} catch {
  pglite = null;
}
const skip = pglite ? false : "PGlite is not installed (npm install --no-save @electric-sql/pglite)";

let db: any;
let s: Schema;
let svc: Svc;
let shop: Shopify;
let eq: (a: unknown, b: unknown) => unknown;

/** Work handed to Next's after(): run by hand with runAfter(). */
const pending: Array<() => unknown> = [];
async function runAfter() {
  const jobs = pending.splice(0);
  await Promise.all(jobs.map((j) => j()));
}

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
  fakeModule(require.resolve("next/server"), { after: (fn: () => unknown) => void pending.push(fn) });
  svc = require("../src/lib/key/service");
  shop = require("../src/lib/key/adapters/shopify");
});

const ADDRESS = { name: "Rae Sample", address1: "1 Elm St", address2: "", city: "Reseda", province: "CA", zip: "91335", country: "US" };
const NEW_ADDRESS = { ...ADDRESS, address1: "22 Oak Ave", zip: "91401" };
let nextNo = 100;

async function newMember(word: string) {
  const [m] = await db.insert(s.keyMembers).values({ clerkUserId: `t_${word}`, memberNo: nextNo++, vanity: word, status: "active", email: `${word}@example.com`, tiktokHandle: word }).returning();
  return m;
}
const scentRow = async (memberId: string) => (await db.select().from(s.keyGiftBoxRequests).where(eq(s.keyGiftBoxRequests.memberId, memberId)))[0];
const ops = (op: string) => shop.mockShopifyLog.filter((l) => l.op === op);

type Adapter = typeof shop.mockShopify;
/** Swap one mock method for the length of a test; the original always comes back. */
async function withFake<K extends keyof Adapter>(key: K, fake: Adapter[K], fn: () => Promise<void>) {
  const real = shop.mockShopify[key];
  (shop.mockShopify as unknown as Record<string, unknown>)[key as string] = fake;
  try {
    await fn();
  } finally {
    (shop.mockShopify as unknown as Record<string, unknown>)[key as string] = real;
  }
}

let draftNo = 500;
/** Shopify "makes" the draft, a little slowly, so taps at once really overlap. */
function madeDraft(calls: unknown[]): Adapter["createGiftBoxDraftOrder"] {
  return async (g) => {
    calls.push(g);
    await new Promise((r) => setTimeout(r, 25));
    const n = draftNo++;
    return { ok: true, ref: `gid://shopify/DraftOrder/${n}`, name: `#D${n}`, message: "ok", mock: false };
  };
}
function updatedDraft(calls: Array<{ id: string; change: string; title: string | null; address1: string | null | undefined }>): Adapter["updateGiftBoxDraftOrder"] {
  return async (id, g, change) => {
    calls.push({ id, change, title: g.item?.title ?? null, address1: g.shipTo.address1 });
    return { ok: true, ref: id, name: null, message: "ok", mock: false };
  };
}

/** A member whose scent request already has a draft order. */
async function draftedMember(word: string, scent = "Cannoli") {
  const m = await newMember(word);
  await withFake("createGiftBoxDraftOrder", madeDraft([]), async () => {
    assert.equal((await svc.requestScent(m, scent, ADDRESS, "card")).ok, true);
    await runAfter();
  });
  const row = await scentRow(m.id);
  assert.ok(svc.draftMade(row.shopifyDraftOrderId));
  return { m, row };
}

test("pick → the draft order is made once, in the background; a double tap, a third tap and the button make no second one", { skip }, async () => {
  const m = await newMember("rae");
  const calls: unknown[] = [];
  await withFake("createGiftBoxDraftOrder", madeDraft(calls), async () => {
    // Two taps at once: one request, and nothing reaches Shopify before the screen has answered.
    const taps = await Promise.all([svc.requestScent(m, "Cannoli", ADDRESS, "card"), svc.requestScent(m, "Cannoli", ADDRESS, "card")]);
    assert.ok(taps.every((t) => t.ok));
    assert.equal(calls.length, 0, "the pick never waits on Shopify");
    assert.ok(pending.length >= 1);
    // The background work for both taps, and the team's button, all at once.
    const row0 = await scentRow(m.id);
    const [, manual] = await Promise.all([runAfter(), svc.createGiftBoxDraft(row0.id)]);
    assert.equal(calls.length, 1, "exactly one draft order");
    assert.equal(manual.ok || /being made/.test(manual.message), true);
    const row = await scentRow(m.id);
    assert.match(row.shopifyDraftOrderId, /^gid:\/\/shopify\/DraftOrder\/\d+$/);
    assert.match(row.shopifyDraftOrderName, /^#D\d+$/);
    // It is the scent, with its own variant, to their address.
    const g = calls[0] as { item: { title: string; variantId: string }; shipTo: { address1: string }; email: string };
    assert.equal(g.item.title, "Cannoli (creator scent)");
    assert.match(g.item.variantId, /ProductVariant/);
    assert.equal(g.shipTo.address1, "1 Elm St");
    assert.equal(g.email, "rae@example.com");
    // A third tap later, and the button again: still the one draft.
    assert.equal((await svc.requestScent(m, "Cannoli", ADDRESS, "card")).ok, true);
    await runAfter();
    assert.match((await svc.createGiftBoxDraft(row.id)).message, /already exists/);
    assert.equal(calls.length, 1);
    assert.equal((await scentRow(m.id)).shopifyDraftOrderId, row.shopifyDraftOrderId);
  });
});

test("mock Shopify or a failed create: nothing stored, the pick still works, the Ship list button is back (and works)", { skip }, async () => {
  // Mock (Shopify not connected): asked once, no draft id, no "being made" mark left behind.
  const a = await newMember("mo");
  const before = ops("createGiftBoxDraftOrder").length;
  assert.equal((await svc.requestScent(a, "E-Mochi", ADDRESS, "onboarding")).ok, true);
  await runAfter();
  assert.equal(ops("createGiftBoxDraftOrder").length, before + 1);
  const ra = await scentRow(a.id);
  assert.equal(ra.shopifyDraftOrderId, null);
  assert.equal(svc.draftBeingMade(ra.shopifyDraftOrderId), false);

  // Shopify refuses: the claim is let go, so the button shows again, and the button then makes it.
  const b = await newMember("fay");
  await withFake("createGiftBoxDraftOrder", async () => ({ ok: false, ref: null, name: null, message: "Zip is invalid", mock: false }), async () => {
    assert.equal((await svc.requestScent(b, "Pulse", ADDRESS, "card")).ok, true);
    await runAfter();
  });
  const rb = await scentRow(b.id);
  assert.equal(rb.shopifyDraftOrderId, null);
  assert.equal(svc.draftMade(rb.shopifyDraftOrderId) || svc.draftBeingMade(rb.shopifyDraftOrderId), false, "button shows");
  const calls: unknown[] = [];
  await withFake("createGiftBoxDraftOrder", madeDraft(calls), async () => {
    const res = await svc.createGiftBoxDraft(rb.id);
    assert.equal(res.ok, true);
  });
  assert.equal(calls.length, 1);
  assert.ok(svc.draftMade((await scentRow(b.id)).shopifyDraftOrderId));

  // An after() that can't run (no request) never fails the pick either.
  const c = await newMember("noafter");
  const fakeAfter = require.cache[require.resolve("next/server")]!.exports as { after: (fn: () => unknown) => void };
  const keep = fakeAfter.after;
  fakeAfter.after = () => {
    throw new Error("`after` was called outside a request scope.");
  };
  try {
    assert.equal((await svc.requestScent(c, "Pulse", ADDRESS, "card")).ok, true);
  } finally {
    fakeAfter.after = keep;
  }
  assert.equal((await scentRow(c.id)).shopifyDraftOrderId, null);
});

test("a stale 'being made' mark (the call died) gives the button back; a fresh one does not", { skip }, async () => {
  const now = new Date("2026-12-11T20:00:00Z");
  assert.equal(svc.draftBeingMade(`making:${new Date(now.getTime() - 60_000).toISOString()}`, now), true);
  assert.equal(svc.draftBeingMade(`making:${new Date(now.getTime() - 6 * 60_000).toISOString()}`, now), false);
  assert.equal(svc.draftMade("making:2026-12-11T20:00:00.000Z"), false);
  assert.equal(svc.draftMade("gid://shopify/DraftOrder/1"), true);
  assert.equal(svc.draftMade(null), false);

  const m = await newMember("stale");
  await svc.requestScent(m, "Cannoli", ADDRESS, "card");
  pending.length = 0;
  const row = await scentRow(m.id);
  await db.update(s.keyGiftBoxRequests).set({ shopifyDraftOrderId: `making:${new Date(Date.now() - 60_000).toISOString()}` }).where(eq(s.keyGiftBoxRequests.id, row.id));
  const calls: unknown[] = [];
  await withFake("createGiftBoxDraftOrder", madeDraft(calls), async () => {
    assert.match((await svc.createGiftBoxDraft(row.id)).message, /being made/);
    assert.equal(calls.length, 0);
    await db.update(s.keyGiftBoxRequests).set({ shopifyDraftOrderId: `making:${new Date(Date.now() - 10 * 60_000).toISOString()}` }).where(eq(s.keyGiftBoxRequests.id, row.id));
    assert.equal((await svc.createGiftBoxDraft(row.id)).ok, true);
    assert.equal(calls.length, 1);
  });
});

test("team changes the scent on a drafted row → the draft is UPDATED to the new scent (no second draft)", { skip }, async () => {
  const { m, row } = await draftedMember("lia");
  const creates = ops("createGiftBoxDraftOrder").length;
  const ups: Array<{ id: string; change: string; title: string | null; address1: string | null | undefined }> = [];
  await withFake("createGiftBoxDraftOrder", async () => assert.fail("must not create a second draft"), async () => {
    await withFake("updateGiftBoxDraftOrder", updatedDraft(ups), async () => {
      const res = await svc.changeScentRequest(row.id, "Not Vanilla", "team@example.com");
      assert.equal(res.ok, true);
      assert.equal(res.ok && res.draft?.updated, true);
    });
  });
  assert.deepEqual(ups, [{ id: row.shopifyDraftOrderId, change: "scent", title: "Not Vanilla (creator scent)", address1: "1 Elm St" }]);
  assert.equal(ops("createGiftBoxDraftOrder").length, creates);
  const after = await scentRow(m.id);
  assert.equal(after.scent, "Not Vanilla");
  assert.equal(after.shopifyDraftOrderId, row.shopifyDraftOrderId);
  assert.doesNotMatch(after.note ?? "", /could not update/);
});

test("My Card saves a new address on a drafted row → the draft's address is UPDATED, in the background", { skip }, async () => {
  const { m, row } = await draftedMember("ana");
  const ups: Array<{ id: string; change: string; title: string | null; address1: string | null | undefined }> = [];
  await withFake("createGiftBoxDraftOrder", async () => assert.fail("must not create a second draft"), async () => {
    await withFake("updateGiftBoxDraftOrder", updatedDraft(ups), async () => {
      await svc.updateWaitingShipTo(m.id, NEW_ADDRESS);
      assert.equal(ups.length, 0, "the creator's save never waits on Shopify");
      await runAfter();
    });
  });
  assert.deepEqual(ups, [{ id: row.shopifyDraftOrderId, change: "address", title: "Cannoli (creator scent)", address1: "22 Oak Ave" }]);
  assert.equal(((await scentRow(m.id)).shipTo as { address1: string }).address1, "22 Oak Ave");

  // A row with no draft yet: the address moves, Shopify is not asked.
  const fresh = await newMember("nodraft");
  await svc.requestScent(fresh, "Pulse", ADDRESS, "card");
  pending.length = 0;
  const before = ops("updateGiftBoxDraftOrder").length;
  await svc.updateWaitingShipTo(fresh.id, NEW_ADDRESS);
  await runAfter();
  assert.equal(ops("updateGiftBoxDraftOrder").length, before);
});

test("the update fails → a clear note on the row (shown on the Ship list), never a second draft; a later update that works clears it", { skip }, async () => {
  const { m, row } = await draftedMember("zoe");
  const creates = ops("createGiftBoxDraftOrder").length;
  // The mock adapter's update never reaches Shopify, so it reports not updated.
  const res = await svc.changeScentRequest(row.id, "Pulse", "team@example.com");
  assert.equal(res.ok, true);
  assert.equal(res.ok && res.draft?.ok, false);
  let r = await scentRow(m.id);
  assert.ok(r.note.startsWith(`Scent changed after draft ${row.shopifyDraftOrderName} and Shopify could not update it: fix that draft in Shopify.`), r.note);
  assert.match(r.note, /Scent changed from Cannoli to Pulse by team@example\.com/, "who changed it is kept");
  assert.equal(r.shopifyDraftOrderId, row.shopifyDraftOrderId);
  assert.equal(ops("createGiftBoxDraftOrder").length, creates, "no second draft");
  assert.equal(ops("updateGiftBoxDraftOrder").at(-1)?.detail.startsWith(`${row.shopifyDraftOrderId}:scent:`), true);

  // The address fails too: one "fix that draft" line (the newest), not a pile of them.
  await svc.updateWaitingShipTo(m.id, NEW_ADDRESS);
  await runAfter();
  r = await scentRow(m.id);
  assert.ok(r.note.startsWith(`Address changed after draft ${row.shopifyDraftOrderName} and Shopify could not update it`), r.note);
  assert.equal((r.note.match(/could not update it/g) ?? []).length, 1);
  assert.equal(ops("createGiftBoxDraftOrder").length, creates);

  // Shopify answers again on the next change: the warning goes, the history stays.
  await withFake("updateGiftBoxDraftOrder", updatedDraft([]), async () => {
    await svc.updateWaitingShipTo(m.id, ADDRESS);
    await runAfter();
  });
  r = await scentRow(m.id);
  assert.doesNotMatch(r.note ?? "", /could not update/);
  assert.match(r.note ?? "", /Scent changed from Cannoli to Pulse/);
});

test("scent changed while Shopify is still making the draft → the new draft is brought in step", { skip }, async () => {
  const m = await newMember("mid");
  const ups: Array<{ id: string; change: string; title: string | null; address1: string | null | undefined }> = [];
  await withFake("updateGiftBoxDraftOrder", updatedDraft(ups), async () => {
    await withFake("createGiftBoxDraftOrder", madeDraft([]), async () => {
      await svc.requestScent(m, "Cannoli", ADDRESS, "card");
      const making = runAfter();
      await new Promise((r) => setTimeout(r, 5)); // the draft is being made now
      const row = await scentRow(m.id);
      assert.equal(svc.draftBeingMade(row.shopifyDraftOrderId), true);
      const res = await svc.changeScentRequest(row.id, "E-Mochi", "team@example.com");
      assert.equal(res.ok && res.draft?.updated, false, "nothing to update yet");
      await making;
    });
  });
  assert.equal(ups.length, 1);
  assert.equal(ups[0].change, "scent");
  assert.equal(ups[0].title, "E-Mochi (creator scent)");
});

test("VIP boxes stay manual: nothing automatic, and the button still makes one", { skip }, async () => {
  const m = await newMember("vipper");
  await db.insert(s.keyGiftBoxRequests).values({ memberId: m.id, kind: "vip_box", shipTo: ADDRESS, requestedFrom: "path" });
  const before = ops("createGiftBoxDraftOrder").length;
  assert.equal((await svc.draftScentFor(m.id)).ok, false);
  assert.equal(ops("createGiftBoxDraftOrder").length, before);
  const [box] = await db.select().from(s.keyGiftBoxRequests).where(eq(s.keyGiftBoxRequests.memberId, m.id));
  const calls: Array<{ item?: unknown }> = [];
  await withFake("createGiftBoxDraftOrder", madeDraft(calls), async () => {
    assert.equal((await svc.createGiftBoxDraft(box.id)).ok, true);
  });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].item, undefined, "the gift box, not a scent");
});

/* ---- Dec 12 2026: a creator's order goes straight into Orders, never sits in Drafts ---- */

let orderNo = 49400;
function placedOrder(calls: string[]): Adapter["completeGiftBoxDraftOrder"] {
  return async (id) => {
    calls.push(id);
    const n = orderNo++;
    return { ok: true, ref: `gid://shopify/Order/${n}`, name: `#${n}`, message: "ok", mock: false };
  };
}

test("isOrderName: a draft is #D…, anything else is a placed order", { skip }, () => {
  assert.equal(shop.isOrderName("#D5412"), false);
  assert.equal(shop.isOrderName("D5412"), false);
  assert.equal(shop.isOrderName("#49308"), true);
  assert.equal(shop.isOrderName(null), false);
  assert.equal(shop.isOrderName(""), false);
});

test("pick → the draft is placed as a real order right away (once), and the row shows the order's name", { skip }, async () => {
  const m = await newMember("straightin");
  const made: unknown[] = [];
  const placed: string[] = [];
  await withFake("createGiftBoxDraftOrder", madeDraft(made), async () => {
    await withFake("completeGiftBoxDraftOrder", placedOrder(placed), async () => {
      assert.equal((await svc.requestScent(m, "Cannoli", ADDRESS, "card")).ok, true);
      await runAfter();
      const row = await scentRow(m.id);
      assert.equal(placed.length, 1);
      assert.equal(placed[0], row.shopifyDraftOrderId, "the draft that was just made is the one placed");
      assert.ok(shop.isOrderName(row.shopifyDraftOrderName), `row shows the order (${row.shopifyDraftOrderName})`);
      assert.equal(row.note ?? null, null);
      // The button and the automatic path again: no second draft, no second order.
      const again = await svc.createGiftBoxDraft(row.id);
      assert.equal(again.ok, true);
      assert.match(again.message, /already placed/);
      assert.equal((await svc.draftScentFor(m.id)).ok, true);
    });
  });
  assert.equal(made.length, 1);
  assert.equal(placed.length, 1);
});

test("Shopify refuses to place it → the draft is kept with a clear note; the button places it later and clears the note", { skip }, async () => {
  const m = await newMember("refused");
  await withFake("createGiftBoxDraftOrder", madeDraft([]), async () => {
    await withFake("completeGiftBoxDraftOrder", async () => ({ ok: false, ref: null, name: null, message: "Access denied", mock: false }), async () => {
      assert.equal((await svc.requestScent(m, "Pulse", ADDRESS, "card")).ok, true);
      await runAfter();
    });
  });
  const row = await scentRow(m.id);
  assert.ok(svc.draftMade(row.shopifyDraftOrderId));
  assert.equal(shop.isOrderName(row.shopifyDraftOrderName), false, "still a draft");
  assert.match(row.note ?? "", /could not place it as an order/);
  const placed: string[] = [];
  await withFake("createGiftBoxDraftOrder", async () => assert.fail("must not make a second draft"), async () => {
    await withFake("completeGiftBoxDraftOrder", placedOrder(placed), async () => {
      const res = await svc.createGiftBoxDraft(row.id);
      assert.equal(res.ok, true);
      assert.match(res.message, /placed in Shopify/);
    });
  });
  const after = await scentRow(m.id);
  assert.deepEqual(placed, [row.shopifyDraftOrderId]);
  assert.ok(shop.isOrderName(after.shopifyDraftOrderName));
  assert.doesNotMatch(after.note ?? "", /could not place/);
});

test("scent or address changed AFTER the order is placed → no draft update is tried; the row says to edit the order", { skip }, async () => {
  const m = await newMember("afterorder");
  await withFake("createGiftBoxDraftOrder", madeDraft([]), async () => {
    await withFake("completeGiftBoxDraftOrder", placedOrder([]), async () => {
      assert.equal((await svc.requestScent(m, "Cannoli", ADDRESS, "card")).ok, true);
      await runAfter();
    });
  });
  const row = await scentRow(m.id);
  await withFake("updateGiftBoxDraftOrder", async () => assert.fail("a placed order is not a draft to update"), async () => {
    const res = await svc.changeScentRequest(row.id, "Not Vanilla", "team@example.com");
    assert.equal(res.ok, true);
    assert.equal(res.ok && res.draft?.ok, false);
    await svc.updateWaitingShipTo(m.id, NEW_ADDRESS);
    await runAfter();
  });
  const after = await scentRow(m.id);
  assert.match(after.note ?? "", new RegExp(`order ${row.shopifyDraftOrderName} was placed`));
  assert.match(after.note ?? "", /edit that order in Shopify/);
});

test("VIP box button: the box is placed as a real order too", { skip }, async () => {
  const m = await newMember("vipplaced");
  await db.insert(s.keyGiftBoxRequests).values({ memberId: m.id, kind: "vip_box", shipTo: ADDRESS, requestedFrom: "path" });
  const [box] = await db.select().from(s.keyGiftBoxRequests).where(eq(s.keyGiftBoxRequests.memberId, m.id));
  const placed: string[] = [];
  await withFake("createGiftBoxDraftOrder", madeDraft([]), async () => {
    await withFake("completeGiftBoxDraftOrder", placedOrder(placed), async () => {
      const res = await svc.createGiftBoxDraft(box.id);
      assert.equal(res.ok, true);
      assert.match(res.message, /placed in Shopify/);
    });
  });
  const [after] = await db.select().from(s.keyGiftBoxRequests).where(eq(s.keyGiftBoxRequests.id, box.id));
  assert.equal(placed.length, 1);
  assert.ok(shop.isOrderName(after.shopifyDraftOrderName));
});
