/**
 * "Your path": pick your scent (we send a 50ml bottle), sell 3 bottles to
 * unlock the VIP Ulta box (KEY_CONFIG.path.vipBoxUnlockBottles), film inside Ulta. The rules live in src/lib/key/path.ts (pure); the store
 * here is an in-memory stand-in for key_gift_box_requests with the same
 * "one row per member per kind" rule the database enforces.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  addressComplete,
  boxCount,
  boxUnlocked,
  claimVipBoxWith,
  cleanScentImage,
  cleanVariantId,
  defaultMonthScents,
  findMonthScent,
  monthScentRows,
  monthScentsFrom,
  onboardingSteps,
  onboardingHasScent,
  ONBOARDING_STEP,
  pathCopy,
  pathFigures,
  pathState,
  pathStatusWords,
  requestScentWith,
  changeScentWith,
  scentChoices,
  scentOffered,
  scentReachOut,
  SCENT_FLOW_DONE_STEP,
  type PathShipTo,
  type ScentChangeStore,
  type ShipKind,
  type ShipStore,
} from "../src/lib/key/path";
import { creditedSellers, type LedgerGroup } from "../src/lib/key/bonus";
import { giftBoxDraftOrderRequest } from "../src/lib/key/adapters/shopify";
import { inStoreBonusLabel, inStoreFinePrint } from "../src/lib/key/instore";
import { KEY_CONFIG } from "../src/lib/key/config";

const ROOT = path.join(__dirname, "..");
const JULES = "member-jules";
const ADDRESS: PathShipTo = { name: "Jules Marin", address1: "1234 Sample St", address2: "Apt 5", city: "Los Angeles", province: "CA", zip: "90012", country: "US" };
const MENU = defaultMonthScents();
/** Lifetime Bottles Sold that unlock the VIP Ulta box (config). David's number, 3, is pinned in the "VIP box" test below. */
const GOAL = KEY_CONFIG.path.vipBoxUnlockBottles;
/** The default 50ml Cannoli bottle in Shopify (config monthScents). */
const CANNOLI_50ML = "gid://shopify/ProductVariant/52936035959093";

interface Row {
  memberId: string;
  kind: ShipKind;
  scent: string | null;
  scentVariantId: string | null;
  shipTo: PathShipTo;
  requestedFrom: string;
  status: string;
}

/** The ledger as the app keeps it: one row per sale, refunds as negative rows, each with a status. */
type Sale = { status: "credited" | "held" | "rejected"; bottles: number; source?: "shopify" | "ulta_receipt" | "adjustment" };

function memoryStore(ledger: Sale[] = []) {
  const rows: Row[] = [];
  let inserts = 0;
  const store: ShipStore = {
    async get(memberId, kind) {
      await Promise.resolve();
      return rows.find((r) => r.memberId === memberId && r.kind === kind) ?? null;
    },
    // INSERT … ON CONFLICT (member_id, kind) DO NOTHING
    async insert(row) {
      await Promise.resolve();
      inserts++;
      if (rows.some((r) => r.memberId === row.memberId && r.kind === row.kind)) return false;
      rows.push({ ...row, status: "requested" });
      return true;
    },
    // UPDATE … WHERE member_id = ? AND kind = ? AND status IN ('requested', 'cancelled')
    async amend(memberId, kind, patch) {
      await Promise.resolve();
      const r = rows.find((x) => x.memberId === memberId && x.kind === kind && (x.status === "requested" || x.status === "cancelled"));
      if (!r) return false;
      r.shipTo = patch.shipTo;
      r.status = "requested";
      if (patch.scent !== undefined) r.scent = patch.scent;
      if (patch.scentVariantId !== undefined) r.scentVariantId = patch.scentVariantId;
      if (patch.requestedFrom) r.requestedFrom = patch.requestedFrom;
      return true;
    },
    // The same rule the leaderboard and the pot use (bonus.ts creditedSellers): credited rows only, refunds netted in.
    async lifetimeBottles(memberId) {
      const groups: LedgerGroup[] = ledger.map((s) => ({ memberId, status: s.status, netCents: 0, bottles: s.bottles }));
      return creditedSellers(groups).sellers.find((s) => s.memberId === memberId)?.bottles ?? 0;
    },
  };
  return { store, rows, ledger, inserts: () => inserts };
}

const credited = (bottles: number, source: Sale["source"] = "shopify"): Sale => ({ status: "credited", bottles, source });

/* ------------------------------------------------------------------ scent */

test("pick your scent: one request, with the scent and the address, on the ship list", async () => {
  const m = memoryStore();
  const res = await requestScentWith(m.store, { memberId: JULES, offered: true, scent: "Cannoli", menu: MENU, shipTo: ADDRESS, from: "onboarding" });
  assert.deepEqual(res, { ok: true, created: true, scent: "Cannoli" });
  assert.equal(m.rows.length, 1);
  assert.deepEqual(m.rows[0], { memberId: JULES, kind: "scent", scent: "Cannoli", scentVariantId: CANNOLI_50ML, shipTo: ADDRESS, requestedFrom: "onboarding", status: "requested" });
});

test("pick your scent: the free scent is a full 50ml bottle; each starting scent carries its 50ml Shopify variant", () => {
  assert.equal(pathCopy().scent.sub, "We send a 50ml bottle.");
  assert.deepEqual(
    MENU.map((s) => [s.name, s.shopifyVariantId]),
    [
      ["Cannoli", CANNOLI_50ML],
      ["E-Mochi", "gid://shopify/ProductVariant/52936041726261"],
      ["Not Vanilla", "gid://shopify/ProductVariant/52936041431349"],
      ["Pulse", "gid://shopify/ProductVariant/52823217733941"],
    ],
  );
  // Each is a variant the Back Room itself would accept, and the list is exactly config's.
  for (const s of MENU) assert.equal(cleanVariantId(s.shopifyVariantId), s.shopifyVariantId, s.name);
  assert.deepEqual(MENU, KEY_CONFIG.path.monthScents.map((s) => ({ name: s.name, image: s.image, shopifyVariantId: s.shopifyVariantId })));
  // What David saves in the Back Room still wins over the defaults (a scent saved with no variant has none).
  assert.equal(findMonthScent(monthScentsFrom([{ slot: 1, name: "Cannoli", image: null, shopifyVariantId: null }]), "Cannoli")?.shopifyVariantId, null);
});

test("pick your scent: a double tap (or six at once) makes one request", async () => {
  const m = memoryStore();
  const all = await Promise.all(Array.from({ length: 6 }, () => requestScentWith(m.store, { memberId: JULES, offered: true, scent: "Pulse", menu: MENU, shipTo: ADDRESS, from: "onboarding" })));
  assert.equal(m.rows.length, 1, "one row, however many taps");
  assert.equal(all.filter((r) => r.ok && r.created).length, 1, "exactly one tap created it");
  assert.ok(all.every((r) => r.ok && r.scent === "Pulse"));
  // And again later: still one.
  await requestScentWith(m.store, { memberId: JULES, offered: true, scent: "Pulse", menu: MENU, shipTo: ADDRESS, from: "card" });
  assert.equal(m.rows.length, 1);
});

test("pick your scent: skip at onboarding makes nothing, and the scent can be picked later from My Card", async () => {
  const m = memoryStore();
  // "Not now": the onboarding step never calls the request. Nothing is on the ship list, and the path says "pick".
  assert.equal(m.rows.length, 0);
  assert.deepEqual(pathState({ scent: await m.store.get(JULES, "scent"), box: null, lifetimeBottles: 0 }).scent, { state: "pick" });
  // Later, from My Card.
  const res = await requestScentWith(m.store, { memberId: JULES, offered: true, scent: "E-Mochi", menu: MENU, shipTo: ADDRESS, from: "card" });
  assert.deepEqual(res, { ok: true, created: true, scent: "E-Mochi" });
  assert.equal(m.rows.length, 1);
  assert.equal(m.rows[0].requestedFrom, "card");
  assert.deepEqual(pathState({ scent: await m.store.get(JULES, "scent"), box: null, lifetimeBottles: 0 }).scent, { state: "on_its_way", scent: "E-Mochi" });
});

test("pick your scent: once picked, the creator cannot change it (the server refuses); one scent per creator either way", async () => {
  const m = memoryStore();
  await requestScentWith(m.store, { memberId: JULES, offered: true, scent: "Cannoli", menu: MENU, shipTo: ADDRESS, from: "onboarding" });
  // They went Back and tapped another card (or a stale My Card form): refused, nothing changes.
  const changed = await requestScentWith(m.store, { memberId: JULES, offered: true, scent: "Not Vanilla", menu: MENU, shipTo: { ...ADDRESS, address1: "99 New Rd" }, from: "onboarding" });
  assert.deepEqual(changed, { ok: false, reason: "picked", scent: "Cannoli" });
  assert.equal(m.rows.length, 1);
  assert.equal(m.rows[0].scent, "Cannoli");
  assert.equal(m.rows[0].shipTo.address1, "1234 Sample St");
  // The same scent again (Continue on the read-only step, a double tap) is fine and changes nothing.
  assert.deepEqual(await requestScentWith(m.store, { memberId: JULES, offered: true, scent: "cannoli", menu: MENU, shipTo: ADDRESS, from: "card" }), { ok: true, created: false, scent: "Cannoli" });
  // Sent: still refused, still what it was.
  m.rows[0].status = "sent";
  const late = await requestScentWith(m.store, { memberId: JULES, offered: true, scent: "Pulse", menu: MENU, shipTo: ADDRESS, from: "card" });
  assert.deepEqual(late, { ok: false, reason: "picked", scent: "Cannoli" });
  assert.equal(m.rows.length, 1);
  assert.equal(m.rows[0].scent, "Cannoli");
  assert.deepEqual(pathState({ scent: m.rows[0], box: null, lifetimeBottles: 0 }).scent, { state: "sent", scent: "Cannoli" });
  // Two taps at once on different cards: one wins, the other is refused, never a switch.
  const race = memoryStore();
  const both = await Promise.all(["Pulse", "E-Mochi"].map((scent) => requestScentWith(race.store, { memberId: JULES, offered: true, scent, menu: MENU, shipTo: ADDRESS, from: "onboarding" })));
  assert.equal(race.rows.length, 1);
  assert.deepEqual(both.map((r) => r.ok), [true, false]);
  assert.equal(race.rows[0].scent, "Pulse");
});

/* -------------------------------------------- the free scent: new people only */

const CUTOFF = KEY_CONFIG.path.scentOfferStartsAt;
const before = new Date(Date.parse(CUTOFF) - 60_000);
const after = new Date(Date.parse(CUTOFF) + 60_000);

test("new people only: the cutoff is the moment the scent pick went live (a96297e, Dec 6 2026 23:29:25 Pacific)", () => {
  assert.equal(new Date(CUTOFF).toISOString(), "2026-12-07T07:29:25.000Z");
  // Exactly at the cutoff counts as new.
  assert.equal(scentOffered({ joinedAt: new Date(CUTOFF), status: "active", onboardingStep: 4 }), true);
});

test("new people only: an existing member (joined before, onboarded) is never offered the scent, and the server refuses her request", async () => {
  const existing = { joinedAt: before, status: "active", onboardingStep: 4 };
  assert.equal(scentOffered(existing), false);
  for (const status of ["paused", "removed"]) assert.equal(scentOffered({ ...existing, status }), false, status);
  const m = memoryStore();
  const res = await requestScentWith(m.store, { memberId: JULES, offered: scentOffered(existing), scent: "Cannoli", menu: MENU, shipTo: ADDRESS, from: "card" });
  assert.deepEqual(res, { ok: false, reason: "not_offered" });
  assert.equal(m.rows.length, 0);
  assert.equal(m.inserts(), 0, "a refused request never reaches the table");
  // Her path: two stops, no empty or locked scent stop.
  const path = pathState({ scent: null, box: null, lifetimeBottles: 2, scentOffered: false });
  assert.deepEqual(path.scent, { state: "none" });
  assert.equal(path.stops, 2);
  assert.deepEqual(path.box, { state: "locked", bottles: 2, goal: GOAL, progress: 2 / GOAL });
  // The box and the video are hers like everyone's: all done once both are.
  assert.equal(pathState({ scent: null, box: { kind: "vip_box", scent: null, status: "sent" }, lifetimeBottles: 9, video: "approved", scentOffered: false }).allDone, true);
  // A cancelled row does not open the offer either.
  m.rows.push({ memberId: JULES, kind: "scent", scent: "Pulse", scentVariantId: null, shipTo: ADDRESS, requestedFrom: "card", status: "cancelled" });
  assert.deepEqual(await requestScentWith(m.store, { memberId: JULES, offered: false, scent: "Cannoli", menu: MENU, shipTo: ADDRESS, from: "card" }), { ok: false, reason: "not_offered" });
  assert.deepEqual(pathState({ scent: m.rows[0], box: null, lifetimeBottles: 0, scentOffered: false }).scent, { state: "none" });
});

test("new people only: a member who signs up after the cutoff is offered it, while onboarding and after", async () => {
  assert.equal(scentOffered({ joinedAt: after, status: "onboarding", onboardingStep: 1 }), true);
  assert.equal(scentOffered({ joinedAt: after, status: "active", onboardingStep: 5 }), true);
  assert.equal(scentOffered({ joinedAt: after.toISOString(), status: "active" }), true, "a date as text works too");
  // A pre-built creator (Back Room → Add a creator) gets her member row when she claims her invite, so she is new too.
  const claimSrc = fs.readFileSync(path.join(ROOT, "src/lib/key/service.ts"), "utf8");
  assert.match(claimSrc, /applyPrebuildToMember\(invite\.id, member\.id\)/);
  assert.equal(scentOffered({ joinedAt: new Date(), status: "onboarding", onboardingStep: 2 }), true);
  const m = memoryStore();
  assert.deepEqual(await requestScentWith(m.store, { memberId: JULES, offered: true, scent: "Pulse", menu: MENU, shipTo: ADDRESS, from: "onboarding" }), { ok: true, created: true, scent: "Pulse" });
  // Her path: three stops.
  const fresh = pathState({ scent: null, box: null, lifetimeBottles: 0, scentOffered: true });
  assert.deepEqual(fresh.scent, { state: "pick" });
  assert.equal(fresh.stops, 3);
});

test("new people only: someone mid-onboarding at the cutoff is offered it, and keeps the offer after she finishes", () => {
  // Joined before the cutoff, still signing up when it went live.
  assert.equal(scentOffered({ joinedAt: before, status: "onboarding", onboardingStep: 3 }), true);
  // Finished through the scent-first flow ("Enter the House" leaves step 5): "Not now" → "Pick it later from My Card" still holds.
  assert.equal(scentOffered({ joinedAt: before, status: "active", onboardingStep: SCENT_FLOW_DONE_STEP }), true);
  // The flow before it ended on step 4: those members finished before the scent existed.
  assert.equal(scentOffered({ joinedAt: before, status: "active", onboardingStep: 4 }), false);
  assert.equal(scentOffered(null), false);
  assert.equal(scentOffered({ joinedAt: null, status: "active" }), false);
  // The onboarding code really does leave step 5 on finish, and the older flow left 4.
  const actions = fs.readFileSync(path.join(ROOT, "src/app/(key)/key/actions.ts"), "utf8");
  // (Link first, Dec 9 2026: it is written by name; tests/key-onboarding-db.test.ts checks the 5 on a real row.)
  // Since Dec 9 2026 the write is guarded (a member paused mid-onboarding stays paused): completeOnboarding.
  assert.match(actions, new RegExp(`completeOnboarding\\(member\\.id, (${SCENT_FLOW_DONE_STEP}|SCENT_FLOW_DONE_STEP)\\)`));
  const obService = fs.readFileSync(path.join(ROOT, "src/lib/key/onboarding-service.ts"), "utf8");
  assert.match(obService, /status: "active", onboardingStep: doneStep\b/);
  assert.equal(SCENT_FLOW_DONE_STEP, 5);
});

test("new people only: an existing member's scent request is untouched and still shown", async () => {
  const m = memoryStore();
  m.rows.push({ memberId: JULES, kind: "scent", scent: "E-Mochi", scentVariantId: null, shipTo: ADDRESS, requestedFrom: "card", status: "requested" });
  const snapshot = JSON.stringify(m.rows);
  // Not offered any more, yet her request stays exactly as it was and her path shows it (three stops).
  const shown = pathState({ scent: m.rows[0], box: null, lifetimeBottles: 0, scentOffered: false });
  assert.deepEqual(shown.scent, { state: "on_its_way", scent: "E-Mochi" });
  assert.equal(shown.stops, 3);
  assert.deepEqual(await requestScentWith(m.store, { memberId: JULES, offered: false, scent: "E-Mochi", menu: MENU, shipTo: ADDRESS, from: "card" }), { ok: true, created: false, scent: "E-Mochi" });
  assert.deepEqual(await requestScentWith(m.store, { memberId: JULES, offered: false, scent: "Pulse", menu: MENU, shipTo: { ...ADDRESS, zip: "11111" }, from: "card" }), { ok: false, reason: "picked", scent: "E-Mochi" });
  assert.equal(JSON.stringify(m.rows), snapshot, "nothing about the row changed");
  m.rows[0].status = "sent";
  assert.deepEqual(pathState({ scent: m.rows[0], box: null, lifetimeBottles: 0, scentOffered: false }).scent, { state: "sent", scent: "E-Mochi" });
});

/* ----------------------------------------- Ship list: "Change scent" (team) */

function changeStore(rows: Record<string, { kind: string; scent: string | null; status: string; scentVariantId?: string | null; note?: string | null }>) {
  const store: ScentChangeStore = {
    async getById(id) {
      await Promise.resolve();
      const r = rows[id];
      return r ? { kind: r.kind, scent: r.scent, status: r.status } : null;
    },
    // UPDATE … WHERE id = ? AND kind = 'scent' AND status = 'requested'
    async setScent(id, patch) {
      await Promise.resolve();
      const r = rows[id];
      if (!r || r.kind !== "scent" || r.status !== "requested") return false;
      Object.assign(r, patch);
      return true;
    },
  };
  return store;
}

test("change scent (Ship list, team only): an unsent request can be switched, a sent one cannot", async () => {
  const at = new Date("2026-12-08T18:00:00Z");
  const rows = {
    a: { kind: "scent", scent: "Cannoli", status: "requested" },
    b: { kind: "scent", scent: "Cannoli", status: "sent" },
    c: { kind: "vip_box", scent: null, status: "requested" },
  } as Record<string, { kind: string; scent: string | null; status: string; scentVariantId?: string | null; note?: string | null }>;
  const store = changeStore(rows);
  const menu = [...MENU.slice(0, 3), { name: "Pulse", image: null, shopifyVariantId: "44556677" }];
  assert.deepEqual(await changeScentWith(store, { rowId: "a", scent: "pulse", menu, by: "david@lbh.test", at }), { ok: true, changed: true, scent: "Pulse" });
  assert.equal(rows.a.scent, "Pulse");
  assert.equal(rows.a.scentVariantId, "44556677", "the variant on file for the new scent rides along");
  assert.equal(rows.a.note, "Scent changed from Cannoli to Pulse by david@lbh.test on 2026-12-08T18:00:00.000Z", "who and when");
  // Sent: no change.
  assert.deepEqual(await changeScentWith(store, { rowId: "b", scent: "Pulse", menu, by: "x", at }), { ok: false, reason: "sent" });
  assert.equal(rows.b.scent, "Cannoli");
  // Not a scent request, or not there.
  assert.deepEqual(await changeScentWith(store, { rowId: "c", scent: "Pulse", menu, by: "x", at }), { ok: false, reason: "missing" });
  assert.deepEqual(await changeScentWith(store, { rowId: "zzz", scent: "Pulse", menu, by: "x", at }), { ok: false, reason: "missing" });
  // Only this month's scents (or the one it has now).
  assert.deepEqual(await changeScentWith(store, { rowId: "a", scent: "Rocket Man", menu, by: "x", at }), { ok: false, reason: "scent" });
  assert.deepEqual(await changeScentWith(store, { rowId: "a", scent: "Pulse", menu, by: "x", at }), { ok: true, changed: false, scent: "Pulse" });
  // Marked sent in another tab between the read and the write: refused, nothing changes.
  const racy = { kind: "scent", scent: "Cannoli", status: "requested" };
  const r2: ScentChangeStore = { getById: async () => ({ ...racy }), setScent: async () => false };
  assert.deepEqual(await changeScentWith(r2, { rowId: "r", scent: "Pulse", menu, by: "x", at }), { ok: false, reason: "sent" });
  // The select: this month's four, plus the current scent when it has left the list.
  assert.deepEqual(scentChoices(MENU, "Cannoli"), ["Cannoli", "E-Mochi", "Not Vanilla", "Pulse"]);
  assert.deepEqual(scentChoices(MENU, "Rocket Man"), ["Rocket Man", "Cannoli", "E-Mochi", "Not Vanilla", "Pulse"]);
});

test("change scent: the creator side has no change control left; the team form names its row rowId", () => {
  const strip = (f: string) => fs.readFileSync(path.join(ROOT, f), "utf8");
  const card = strip("src/app/(key)/key/card/page.tsx");
  // My Card shows the pick form only while nothing is picked, and the reach-out line while it is on its way.
  assert.match(card, /path\.scent\.state !== "on_its_way" && path\.scent\.state !== "sent" \? \(\s*<ScentPickForm/);
  assert.match(card, /scentReachOut\(member\.memberNo\)/);
  const reach = scentReachOut(418);
  assert.equal(reach.line, "Want a different one? Reach out before it ships.");
  assert.equal(reach.email, KEY_CONFIG.contact.creatorEmail);
  assert.equal(reach.href, `mailto:${KEY_CONFIG.contact.creatorEmail}?subject=Scent%20change%2C%20member%20No.%200418`);
  // Onboarding step 2 shows a pick as it is (no cards) once there is one.
  assert.match(strip("src/app/(key)/key/onboarding/page.tsx"), /if \(mine\) \{/);
  const ship = strip("src/app/key-admin/gift-boxes/page.tsx");
  assert.match(ship, /action=\{changeScentAction\}/);
  assert.doesNotMatch(ship, /name="id"/, "a hidden field named id makes React drop which button was pressed");
});

test("pick your scent: only a scent on this month's list, and only with a full address", async () => {
  const m = memoryStore();
  assert.deepEqual(await requestScentWith(m.store, { memberId: JULES, offered: true, scent: "Rocket Man", menu: MENU, shipTo: ADDRESS, from: "onboarding" }), { ok: false, reason: "scent" });
  assert.deepEqual(await requestScentWith(m.store, { memberId: JULES, offered: true, scent: null, menu: MENU, shipTo: ADDRESS, from: "onboarding" }), { ok: false, reason: "scent" });
  assert.deepEqual(await requestScentWith(m.store, { memberId: JULES, offered: true, scent: "Cannoli", menu: MENU, shipTo: { ...ADDRESS, zip: " " }, from: "onboarding" }), { ok: false, reason: "address" });
  assert.deepEqual(await requestScentWith(m.store, { memberId: JULES, offered: true, scent: "Cannoli", menu: MENU, shipTo: null, from: "onboarding" }), { ok: false, reason: "address" });
  assert.equal(m.rows.length, 0);
  assert.equal(m.inserts(), 0, "a refused request never reaches the table");
  // Case and spacing are forgiven; the saved name is the list's own spelling.
  const ok = await requestScentWith(m.store, { memberId: JULES, offered: true, scent: "  e-mochi ", menu: MENU, shipTo: ADDRESS, from: "onboarding" });
  assert.deepEqual(ok, { ok: true, created: true, scent: "E-Mochi" });
  // The Shopify variant David saved for that scent rides along on the request.
  const m2 = memoryStore();
  await requestScentWith(m2.store, { memberId: JULES, offered: true, scent: "Pulse", menu: [{ name: "Pulse", image: null, shopifyVariantId: "44556677" }], shipTo: ADDRESS, from: "onboarding" });
  assert.equal(m2.rows[0].scentVariantId, "44556677");
});

/* ---------------------------------------------------------------- VIP box */

test("VIP box: 2 bottles does not unlock it, 3 does (David's number, from config)", async () => {
  assert.equal(KEY_CONFIG.path.vipBoxUnlockBottles, 3, "David's decision (Dec 9 2026): 3 bottles unlock the VIP Ulta box (was 5)");
  assert.equal(boxUnlocked(GOAL - 1), false);
  assert.equal(boxUnlocked(GOAL), true);
  assert.equal(boxUnlocked(GOAL - 0.1), false);

  const below = memoryStore([credited(1), credited(1)]);
  assert.deepEqual(await claimVipBoxWith(below.store, { memberId: JULES, shipTo: ADDRESS }), { ok: false, reason: "locked", bottles: GOAL - 1, goal: GOAL });
  assert.equal(below.rows.length, 0, "nothing on the ship list");
  assert.equal(below.inserts(), 0);

  const at = memoryStore([credited(2), credited(1)]);
  assert.deepEqual(await claimVipBoxWith(at.store, { memberId: JULES, shipTo: ADDRESS }), { ok: true, created: true });
  assert.deepEqual(at.rows, [{ memberId: JULES, kind: "vip_box", scent: null, scentVariantId: null, shipTo: ADDRESS, requestedFrom: "path", status: "requested" }]);
});

test("VIP box: held sales and refunded bottles do not count; Ulta receipts do", async () => {
  // 2 credited + 3 held (waiting for review) + 2 rejected = 2 that count.
  const held = memoryStore([credited(2), { status: "held", bottles: 3 }, { status: "rejected", bottles: 2 }]);
  assert.deepEqual(await claimVipBoxWith(held.store, { memberId: JULES, shipTo: ADDRESS }), { ok: false, reason: "locked", bottles: 2, goal: GOAL });

  // 4 sold, 2 refunded (a negative credited row) = 2 that count.
  const refunded = memoryStore([credited(4), { status: "credited", bottles: -2, source: "adjustment" }]);
  assert.deepEqual(await claimVipBoxWith(refunded.store, { memberId: JULES, shipTo: ADDRESS }), { ok: false, reason: "locked", bottles: 2, goal: GOAL });
  // A refund on a held sale is held with it: neither row counts.
  const heldRefund = memoryStore([credited(3), { status: "held", bottles: 4 }, { status: "held", bottles: -4, source: "adjustment" }]);
  assert.deepEqual(await claimVipBoxWith(heldRefund.store, { memberId: JULES, shipTo: ADDRESS }), { ok: true, created: true });

  // 2 through the link + 1 approved Ulta receipt = 3.
  const receipts = memoryStore([credited(2), credited(1, "ulta_receipt")]);
  assert.deepEqual(await claimVipBoxWith(receipts.store, { memberId: JULES, shipTo: ADDRESS }), { ok: true, created: true });

  // The held sale is approved later: now it counts (2 + 1 = 3).
  held.ledger.push(credited(1));
  assert.deepEqual(await claimVipBoxWith(held.store, { memberId: JULES, shipTo: ADDRESS }), { ok: true, created: true });
});

test("VIP box: claimed once, however many taps; the count is read on the server at the moment of the claim", async () => {
  const m = memoryStore([credited(3)]);
  const all = await Promise.all(Array.from({ length: 6 }, () => claimVipBoxWith(m.store, { memberId: JULES, shipTo: ADDRESS, from: "card" })));
  assert.equal(m.rows.length, 1, "one box");
  assert.ok(all.every((r) => r.ok));
  assert.equal(all.filter((r) => r.ok && r.created).length, 1, "exactly one tap created it");
  // Again tomorrow: still one, and still fine.
  assert.deepEqual(await claimVipBoxWith(m.store, { memberId: JULES, shipTo: ADDRESS }), { ok: true, created: false });
  assert.equal(m.rows.length, 1);
  // After a refund drops them back under 3 (to 1), the box they already claimed stays theirs.
  m.ledger.push({ status: "credited", bottles: -2, source: "adjustment" });
  assert.deepEqual(await claimVipBoxWith(m.store, { memberId: JULES, shipTo: ADDRESS }), { ok: true, created: false });
  assert.equal(pathState({ scent: null, box: m.rows[0], lifetimeBottles: 1 }).box.state, "on_its_way");

  // A screen that says "unlocked" cannot open it: with 3 on the screen and 2 in the ledger, the claim is refused.
  const stale = memoryStore([credited(2)]);
  assert.deepEqual(await claimVipBoxWith(stale.store, { memberId: JULES, shipTo: ADDRESS }), { ok: false, reason: "locked", bottles: 2, goal: GOAL });
  // Unlocked but no address: asked for the address, nothing created.
  const noAddress = memoryStore([credited(7)]);
  assert.deepEqual(await claimVipBoxWith(noAddress.store, { memberId: JULES, shipTo: { name: "Jules" } }), { ok: false, reason: "address", bottles: 7, goal: GOAL });
  assert.equal(noAddress.rows.length, 0);
});

test("VIP box: a box asked for before this rule is already theirs (never locked, never asked for twice)", async () => {
  // The row the migration leaves behind: an old gift box request, now kind 'vip_box'. This member has sold nothing.
  const m = memoryStore([]);
  m.rows.push({ memberId: JULES, kind: "vip_box", scent: null, scentVariantId: null, shipTo: ADDRESS, requestedFrom: "onboarding", status: "requested" });
  const shown = pathState({ scent: null, box: m.rows[0], lifetimeBottles: 0 });
  assert.equal(shown.box.state, "on_its_way");
  assert.equal(shown.box.progress, 1);
  assert.deepEqual(await claimVipBoxWith(m.store, { memberId: JULES, shipTo: ADDRESS }), { ok: true, created: false });
  assert.equal(m.rows.length, 1);
  // Already sent before the change: shown as sent.
  assert.equal(pathState({ scent: null, box: { kind: "vip_box", scent: null, status: "sent" }, lifetimeBottles: 0 }).box.state, "sent");
  // They can still pick a scent: the two requests sit side by side.
  await requestScentWith(m.store, { memberId: JULES, offered: true, scent: "Cannoli", menu: MENU, shipTo: ADDRESS, from: "card" });
  assert.deepEqual(m.rows.map((r) => r.kind).sort(), ["scent", "vip_box"]);
});

/* --------------------------------------------------------------- the path */

test("the path: what each stop shows for a new member, at 2 of 3, at 3 of 3, and after", () => {
  const fresh = pathState({ scent: null, box: null, lifetimeBottles: 0 });
  assert.deepEqual(fresh, { scent: { state: "pick" }, box: { state: "locked", bottles: 0, goal: GOAL, progress: 0 }, video: "open", videoDone: false, allDone: false, stops: 3, vipLocked: false });
  assert.equal(boxCount(fresh.box), "0 of 3");
  assert.deepEqual(pathStatusWords(fresh), { scent: "Not picked yet", box: "0 of 3", video: "shot inside an Ulta" });

  const two = pathState({ scent: { kind: "scent", scent: "Cannoli", status: "requested" }, box: null, lifetimeBottles: 2 });
  assert.deepEqual(two.box, { state: "locked", bottles: 2, goal: GOAL, progress: 2 / GOAL });
  assert.deepEqual(pathStatusWords(two), { scent: "Cannoli · on its way", box: "2 of 3", video: "shot inside an Ulta" });

  const three = pathState({ scent: { kind: "scent", scent: "Cannoli", status: "sent" }, box: null, lifetimeBottles: 3 });
  assert.equal(three.box.state, "claim");
  assert.equal(three.box.progress, 1);
  assert.equal(boxCount(three.box), "3 of 3");
  // Past the goal the count never reads "12 of 3".
  assert.equal(boxCount(pathState({ scent: null, box: null, lifetimeBottles: 12 }).box), "3 of 3");
  // A refund can leave a negative total: it reads 0 of 3.
  assert.equal(boxCount(pathState({ scent: null, box: null, lifetimeBottles: -1 }).box), "0 of 3");

  const claimed = pathState({ scent: { kind: "scent", scent: "Cannoli", status: "sent" }, box: { kind: "vip_box", scent: null, status: "requested" }, lifetimeBottles: 3 });
  assert.equal(claimed.box.state, "on_its_way");
  assert.equal(claimed.allDone, false, "the video is still open");
  // Home shrinks the strip only when all three are behind them.
  assert.equal(pathState({ scent: { kind: "scent", scent: "Cannoli", status: "sent" }, box: { kind: "vip_box", scent: null, status: "sent" }, lifetimeBottles: 9, video: "approved" }).allDone, true);
  assert.equal(pathState({ scent: null, box: { kind: "vip_box", scent: null, status: "sent" }, lifetimeBottles: 9, video: "approved" }).allDone, false, "a skipped scent keeps the strip open");
  // A video that is still waiting for approval is not done: only approved videos count (and only approved videos are paid).
  const waiting = pathState({ scent: { kind: "scent", scent: "Cannoli", status: "sent" }, box: { kind: "vip_box", scent: null, status: "sent" }, lifetimeBottles: 9, video: "in_review" });
  assert.deepEqual([waiting.video, waiting.videoDone, waiting.allDone], ["in_review", false, false]);
  assert.equal(pathStatusWords(waiting).video, "In review");
  // A cancelled request does not hold the stop.
  assert.equal(pathState({ scent: { kind: "scent", scent: "Pulse", status: "cancelled" }, box: { kind: "vip_box", scent: null, status: "cancelled" }, lifetimeBottles: 1 }).scent.state, "pick");
});

test("the path: the three lines, and every figure from config", () => {
  const f = pathFigures();
  assert.deepEqual(f, { linkRate: "15%", ultaRate: "25%", videoBonus: "$200", topN: KEY_CONFIG.quarterlyBonus.topN, potRate: "5%", unlockBottles: GOAL });
  assert.equal(f.unlockBottles, 3);
  assert.equal(f.linkRate, `${KEY_CONFIG.commissionRate * 100}%`);
  const c = pathCopy();
  assert.deepEqual(c.scent, { title: "Pick your scent.", sub: "We send a 50ml bottle." });
  assert.deepEqual(c.box, { title: "Sell 3 bottles.", sub: "Your VIP Ulta box unlocks." });
  assert.deepEqual(c.video, { title: "Film inside Ulta.", sub: "Get paid $200." });
  // David: "make sure it's clear that only approved videos will be paid out".
  assert.equal(c.videoRule, "$200 per video, paid once it's filmed and approved. Only approved videos are paid.");
  // The same sentence as the first line of the in-store fine print on Submit and The details, word for word.
  assert.equal(c.videoRule, inStoreFinePrint()[0]);
  assert.equal(f.videoBonus, inStoreBonusLabel());
  assert.equal(f.ultaRate, `${KEY_CONFIG.ultaReceiptCommissionRate * 100}%`);
  assert.equal(c.boxDetail, "5 traveler sprays + 1 stick fragrance. On the House.");
});

test("the path is worded from config on every screen: no typed-in unlock count (3, or the old 5), $200, 25% or top 10", () => {
  const files = [
    "src/components/key/path-parts.tsx",
    "src/components/key/path-strip.tsx",
    "src/app/(key)/key/path/page.tsx",
    "src/app/(key)/key/onboarding/page.tsx",
    "src/app/(key)/key/card/page.tsx",
    "src/app/(key)/key/details/page.tsx",
    "src/app/(key)/key/i/[token]/page.tsx",
    "src/app/key-admin/gift-boxes/page.tsx",
    "src/app/key-admin/members/page.tsx",
    "src/lib/key/adapters/email.ts",
  ];
  for (const f of files) {
    const src = fs
      .readFileSync(path.join(ROOT, f), "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/^\s*\/\/.*$/gm, "");
    assert.doesNotMatch(src, /\$200|\b25%|\b15%|top 10\b|Top 10\b/, `${f} types in a figure that config has`);
    assert.doesNotMatch(src, new RegExp(`\\b(${GOAL}|5) bottles?\\b|\\bof (${GOAL}|5)\\b`), `${f} types in the unlock count`);
  }
});

/* ------------------------------------------------------ this month's scents */

test("this month's scents: the starting four, then whatever David saves", () => {
  assert.deepEqual(
    MENU.map((s) => s.name),
    ["Cannoli", "E-Mochi", "Not Vanilla", "Pulse"],
  );
  for (const s of MENU) assert.ok(s.image && fs.existsSync(path.join(ROOT, "public", s.image)), `${s.name} has its bottle picture in the repo`);
  for (const s of KEY_CONFIG.path.scentImages) assert.ok(fs.existsSync(path.join(ROOT, "public", s.image)), `${s.label} picture exists`);
  // Empty table → the starting list.
  assert.deepEqual(monthScentsFrom([]), MENU);
  assert.deepEqual(monthScentsFrom(null), MENU);
  // Saved rows win, in slot order, never more than four.
  const saved = monthScentsFrom([
    { slot: 2, name: "Rocket Man", image: "/key/rocket-man.png", shopifyVariantId: null },
    { slot: 1, name: "Pulse", image: "/key/scents/pulse.webp", shopifyVariantId: "44556677" },
    { slot: 3, name: "  ", image: null, shopifyVariantId: null },
    { slot: 4, name: "Cannoli", image: null, shopifyVariantId: null },
    { slot: 5, name: "Extra", image: null, shopifyVariantId: null },
    { slot: 6, name: "Extra 2", image: null, shopifyVariantId: null },
  ]);
  assert.deepEqual(
    saved.map((s) => s.name),
    ["Pulse", "Rocket Man", "Cannoli", "Extra"],
  );
  assert.equal(findMonthScent(saved, "pulse")?.shopifyVariantId, "44556677");
  assert.equal(findMonthScent(saved, "E-Mochi"), null, "a scent that left the list can no longer be picked");

  // The editor's rows: empty names are empty slots, a repeated name is kept once, slots are renumbered.
  const rows = monthScentRows([
    { name: " Cannoli ", image: "/key/scents/cannoli.webp", variantId: "gid://shopify/ProductVariant/123456" },
    { name: "", image: "/key/scents/pulse.webp", variantId: null },
    { name: "cannoli", image: null, variantId: null },
    { name: "Vanilla   Sky", image: "javascript:alert(1)", customImage: "https://cdn.example.com/sky.webp", variantId: "not a number" },
    { name: "Fifth", image: null, variantId: null },
  ]);
  assert.deepEqual(rows, [
    { slot: 1, name: "Cannoli", image: "/key/scents/cannoli.webp", shopifyVariantId: "gid://shopify/ProductVariant/123456" },
    { slot: 2, name: "Vanilla Sky", image: "https://cdn.example.com/sky.webp", shopifyVariantId: null },
  ]);
  // Pictures: a file under /public or an https address, nothing else.
  assert.equal(cleanScentImage("/key/scents/pulse.webp"), "/key/scents/pulse.webp");
  assert.equal(cleanScentImage("https://cdn.shopify.com/s/files/1/pulse.png?v=2"), "https://cdn.shopify.com/s/files/1/pulse.png?v=2");
  for (const bad of ["http://plain.example.com/a.png", "javascript:alert(1)", "/key/../../etc/passwd.png", "data:image/png;base64,AAAA", '/key/a.png" onerror="x', "", null]) assert.equal(cleanScentImage(bad), null, String(bad));
  assert.equal(cleanVariantId("44556677"), "44556677");
  assert.equal(cleanVariantId("gid://shopify/ProductVariant/44556677"), "gid://shopify/ProductVariant/44556677");
  assert.equal(cleanVariantId("12"), null);
  assert.equal(cleanVariantId("gid://shopify/Product/44556677"), null);
});

test("a scent's draft order (only when Shopify is live) carries the scent, never the gift box variant", () => {
  const scent = giftBoxDraftOrderRequest({ email: "jules@sample.com", shipTo: ADDRESS, memberNo: 418, handle: "jules.wears.it", item: { title: "Cannoli (creator scent)", variantId: null }, variantId: "999999" });
  const input = scent.variables.input as { lineItems: Array<Record<string, unknown>>; tags: string[]; note: string };
  assert.deepEqual(input.lineItems, [{ title: "Cannoli (creator scent)", quantity: 1, originalUnitPriceWithCurrency: { amount: "0.00", currencyCode: "USD" }, requiresShipping: true }]);
  assert.deepEqual(input.tags, ["the-key", "creator-scent"]);
  assert.match(input.note, /Cannoli \(creator scent\) for member No\. 0418 · @jules\.wears\.it/);
  const withVariant = giftBoxDraftOrderRequest({ email: null, shipTo: ADDRESS, memberNo: 1, handle: null, item: { title: "Pulse (creator scent)", variantId: "44556677" } });
  assert.deepEqual((withVariant.variables.input as { lineItems: unknown[] }).lineItems, [{ variantId: "gid://shopify/ProductVariant/44556677", quantity: 1 }]);
  // The VIP box is unchanged.
  const box = giftBoxDraftOrderRequest({ email: null, shipTo: ADDRESS, memberNo: 1, handle: null });
  assert.deepEqual((box.variables.input as { tags: string[] }).tags, ["the-key", "gift-box"]);
});

/* ----------------------------------------------------------- step counters */

test("step counters, link first: approved = link → scent; trial = link only; Share Key invitee = handles → link → scent; no Your path step", () => {
  const names = ["", "handles", "link", "scent", "path"];
  const walk = (opts: { skipsProfile: boolean; skipsScent?: boolean }) =>
    [1, 2, 3, 4].map((s) => onboardingSteps(opts, s)).filter((v, i, a) => i === 0 || v.step !== a[i - 1].step).map((v) => `${names[v.step]} ${v.shown}/${v.of}${v.last ? " last" : ""}`);
  assert.deepEqual(walk({ skipsProfile: true }), ["link 1/2", "scent 2/2 last"]);
  assert.deepEqual(walk({ skipsProfile: true, skipsScent: true }), ["link 1/1 last"]);
  assert.deepEqual(walk({ skipsProfile: false }), ["handles 1/3", "link 2/3", "scent 3/3 last"]);
  assert.deepEqual(walk({ skipsProfile: false, skipsScent: true }), ["handles 1/2", "link 2/2 last"]);
  // The first screen has no Back: the link screen for everyone who applied.
  assert.equal(onboardingSteps({ skipsProfile: true }, 2).first, true);
  assert.equal(onboardingSteps({ skipsProfile: false }, 1).first, true);
  assert.equal(onboardingSteps({ skipsProfile: false }, 2).first, false);
  assert.equal(ONBOARDING_STEP.link, 2, "a waitlist approval's seed (onboardingStep 2) starts them on the link");
  // The scent step: everyone on the VIP List; not a trial member.
  assert.equal(onboardingHasScent({ vip: true }), true);
  assert.equal(onboardingHasScent({}), true);
  assert.equal(onboardingHasScent({ vip: false }), false);
});

/* --------------------------------------------------------------- migration */

function migrationStatements(): string[] {
  return fs
    .readFileSync(path.join(ROOT, "drizzle", "0016_key_scent_path.sql"), "utf8")
    .split("--> statement-breakpoint")
    .map((s) => s.replace(/^\s*--.*$/gm, "").trim())
    .filter(Boolean);
}

test("migration 0016 only touches key_* tables, adds, is safe twice, and runs after everything already applied", () => {
  const statements = migrationStatements();
  assert.equal(statements.length, 6);
  const allowed = [
    /^ALTER TABLE "key_gift_box_requests" ADD COLUMN IF NOT EXISTS "kind" text DEFAULT 'vip_box' NOT NULL$/,
    /^ALTER TABLE "key_gift_box_requests" ADD COLUMN IF NOT EXISTS "scent" text$/,
    /^ALTER TABLE "key_gift_box_requests" ADD COLUMN IF NOT EXISTS "scent_variant_id" text$/,
    /^CREATE UNIQUE INDEX IF NOT EXISTS "key_gift_box_requests_member_kind_unique" ON "key_gift_box_requests" USING btree \("member_id","kind"\)$/,
    // The one thing removed is an index (no data): "one request per member" becomes "one per member per kind".
    /^DROP INDEX IF EXISTS "key_gift_box_requests_member_unique"$/,
    /^CREATE TABLE IF NOT EXISTS "key_month_scents" \(/,
  ];
  statements.forEach((s, i) => assert.match(s.replace(/;$/, ""), allowed[i], s));
  for (const s of statements) {
    assert.doesNotMatch(s, /\b(DROP TABLE|DROP COLUMN|DELETE|TRUNCATE|RENAME|ALTER COLUMN|UPDATE)\b/i, s);
    assert.match(s, /IF (NOT )?EXISTS/, `safe to run twice: ${s}`);
    const tables = [...s.matchAll(/(?:TABLE(?: IF NOT EXISTS)?|ON) "([a-z_]+)"/g)].map((m) => m[1]);
    assert.ok(tables.length > 0 || /^DROP INDEX/.test(s), s);
    assert.ok(tables.every((t) => t.startsWith("key_")), s);
  }
  // The new rule exists before the old one is removed.
  assert.ok(statements.findIndex((s) => s.startsWith("CREATE UNIQUE INDEX")) < statements.findIndex((s) => s.startsWith("DROP INDEX")));
  // Existing rows become VIP box requests through the default: no backfill statement is needed (or present).
  assert.match(statements[0], /DEFAULT 'vip_box' NOT NULL/);

  const journal = JSON.parse(fs.readFileSync(path.join(ROOT, "drizzle", "meta", "_journal.json"), "utf8")) as { entries: Array<{ idx: number; tag: string; when: number }> };
  const mine = journal.entries.find((e) => e.tag === "0016_key_scent_path");
  assert.ok(mine, "0016 is in the journal");
  assert.equal(mine.idx, 16);
  // drizzle skips a migration whose `when` is older than the last one applied, so this one must be newer than
  // everything before it. Later migrations may follow it (0017): they must be newer still.
  for (const e of journal.entries) if (e !== mine) assert.ok(e.idx < mine.idx ? mine.when > e.when : e.when > mine.when, `0016 runs after ${e.tag}`);
  assert.ok(mine.when > 1796624000000, "after 0013 (1796620400000) and 0014 (1796624000000)");
});

test("migration 0016 on a database that already has gift box requests: every one is kept, as a VIP box already theirs", async (t) => {
  // Runs against a real Postgres (PGlite, in memory) when it is installed; it is a local dev tool, not a dependency.
  const mod = await import("@electric-sql/pglite" as string).catch(() => null);
  if (!mod) return t.skip("@electric-sql/pglite is not installed (npm install --no-save @electric-sql/pglite)");
  const pg = new mod.PGlite();
  const run = async (file: string) => {
    for (const stmt of fs.readFileSync(path.join(ROOT, "drizzle", file), "utf8").split("--> statement-breakpoint")) if (stmt.trim()) await pg.exec(stmt.trim());
  };
  const files = fs
    .readdirSync(path.join(ROOT, "drizzle"))
    .filter((f) => /^\d{4}_.*\.sql$/.test(f))
    .sort();
  for (const f of files.filter((f) => f < "0016")) await run(f);
  // The live database as it is today: two members asked for the gift box (one already sent), one never did.
  await pg.exec(`
    insert into key_members (id, member_no, clerk_user_id, status) values
      ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1', 1, 'user_1', 'active'),
      ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2', 2, 'user_2', 'active'),
      ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb3', 3, 'user_3', 'active');
    insert into key_gift_box_requests (id, member_id, status, ship_to, requested_from, created_at) values
      ('cccccccc-cccc-4ccc-8ccc-ccccccccccc1', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1', 'requested', '{"address1":"1 First St","city":"LA","zip":"90001"}', 'onboarding', '2026-12-01T18:00:00Z'),
      ('cccccccc-cccc-4ccc-8ccc-ccccccccccc2', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2', 'sent', '{"address1":"2 Second St","city":"LA","zip":"90002"}', 'card', '2026-12-02T18:00:00Z');
  `);
  const before = (await pg.query(`select id, member_id, status, ship_to, requested_from, created_at from key_gift_box_requests order by id`)).rows;
  await run("0016_key_scent_path.sql");
  const snap = async () => (await pg.query(`select id, member_id, status, ship_to, requested_from, created_at, kind, scent, scent_variant_id from key_gift_box_requests order by id`)).rows as Array<Record<string, unknown>>;
  const first = await snap();
  await run("0016_key_scent_path.sql"); // twice: must not error or change anything
  const second = await snap();
  assert.deepEqual(second, first, "the second run changes nothing");
  assert.equal(first.length, 2, "no request was lost or added");
  // Every old column is untouched…
  assert.deepEqual(
    first.map(({ kind: _k, scent: _s, scent_variant_id: _v, ...rest }) => rest),
    before,
  );
  // …and each old request now reads as a VIP box request, with its status kept (still to send / already sent).
  assert.deepEqual(
    first.map((r) => [r.kind, r.status, r.scent]),
    [
      ["vip_box", "requested", null],
      ["vip_box", "sent", null],
    ],
  );
  // The same member can now also have a scent request, but still only one of each.
  await pg.exec(`insert into key_gift_box_requests (member_id, kind, scent, ship_to) values ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1', 'scent', 'Cannoli', '{}')`);
  await assert.rejects(pg.exec(`insert into key_gift_box_requests (member_id, kind, scent, ship_to) values ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1', 'scent', 'Pulse', '{}')`), /unique|duplicate/i);
  await assert.rejects(pg.exec(`insert into key_gift_box_requests (member_id, ship_to) values ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1', '{}')`), /unique|duplicate/i, "the default kind is vip_box, and they already have one");
  // Old code running for a moment against the new table (the deploy window): its insert has no kind and no conflict target.
  await pg.exec(`insert into key_gift_box_requests (member_id, ship_to, requested_from) values ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb3', '{}', 'onboarding') on conflict do nothing`);
  await pg.exec(`insert into key_gift_box_requests (member_id, ship_to, requested_from) values ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb3', '{}', 'onboarding') on conflict do nothing`);
  assert.equal(Number((await pg.query(`select count(*) c from key_gift_box_requests where member_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb3'`)).rows[0].c), 1);
  // The scents table starts empty (the app shows the starting list from config until David saves his own).
  assert.equal(Number((await pg.query(`select count(*) c from key_month_scents`)).rows[0].c), 0);
  const idx = (await pg.query(`select indexname from pg_indexes where tablename = 'key_gift_box_requests' order by 1`)).rows.map((r: { indexname: string }) => r.indexname);
  assert.deepEqual(idx, ["key_gift_box_requests_member_kind_unique", "key_gift_box_requests_pkey", "key_gift_box_requests_status_idx"]);
  await pg.close();
});

test("address: a street, a city and a ZIP make it complete", () => {
  assert.equal(addressComplete(ADDRESS), true);
  assert.equal(addressComplete({ ...ADDRESS, address2: null, province: null }), true);
  for (const k of ["address1", "city", "zip"] as const) assert.equal(addressComplete({ ...ADDRESS, [k]: "" }), false, k);
  assert.equal(addressComplete(null), false);
});
