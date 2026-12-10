/**
 * The door's filter (David's decisions, Dec 8 2026), pure rules: the "grow together" box, proof
 * scoring and routing (0 → trial, 1–3 → waitlist), the trial's one-time 50% code, the VIP List
 * window, and use it or lose it (30 days, not retroactive, fresh 30 days after an un-pause).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  buildPauseEmail,
  buildTrialEmail,
  checkProofs,
  cleanProofUrl,
  daysLeftForVip,
  daysLeftToSell,
  dollars,
  earnsVip,
  growTogetherTicked,
  pauseDueAt,
  proofBadge,
  routeForProofs,
  salesClockStart,
  shouldPause,
  showVipCelebration,
  trialAllowed,
  trialBottle,
  trialBuyOptions,
  trialBuyUrl,
  trialCode,
  trialPriceCents,
  trialCodeMissingLine,
  trialLinkView,
  trialScreenUrl,
  trialShopUrl,
  usedOwnTrialCode,
  variantNumber,
  vipWindow,
  withRate,
} from "../src/lib/key/filter";
import { mockShopify, mockShopifyLog, trialDiscountCreateRequest } from "../src/lib/key/adapters";
import { pathState } from "../src/lib/key/path";
import { holdReasonLabel } from "../src/lib/key/leak";
import { KEY_CONFIG } from "../src/lib/key/config";
import { fitWithin, uploadTooBig } from "../src/lib/key/apply-upload";

const DAY = 86_400_000;
const none = { saleUrl: null, saleShot: null, lastSale: null, statsShot: null, skipSale: false, skipLastSale: false, skipStats: false };
const allSkipped = { ...none, skipSale: true, skipLastSale: true, skipStats: true };

test("the 'grow together' box is required: only a ticked box passes, and the server checks it before anything is saved", () => {
  assert.equal(growTogetherTicked("on"), true);
  assert.equal(growTogetherTicked(null), false);
  assert.equal(growTogetherTicked(""), false);
  assert.equal(growTogetherTicked("off"), false);
  assert.equal(growTogetherTicked(undefined), false);
  const src = fs.readFileSync(path.join(__dirname, "..", "src", "app", "(key)", "key", "actions.ts"), "utf8");
  const body = src.slice(src.indexOf("export async function applyAction"));
  assert.ok(body.indexOf("growTogetherTicked") > 0 && body.indexOf("growTogetherTicked") < body.indexOf("submitApplication"), "checked before the application is saved");
  assert.match(body, /err=agree/);
  const page = fs.readFileSync(path.join(__dirname, "..", "src", "app", "(key)", "key", "apply", "page.tsx"), "utf8");
  assert.match(page, /name="grow" value="on" required/);
  assert.equal(KEY_CONFIG.apply.longTerm.checkbox, "I'm here to grow together, not just to post.");
});

test("proofs: each step is given or skipped on purpose; the count routes 0 → trial, 1–2 → waitlist, 3 → waitlist", () => {
  assert.deepEqual(checkProofs(none), { ok: false, missing: "sale" });
  assert.deepEqual(checkProofs({ ...none, skipSale: true }), { ok: false, missing: "lastSale" });
  assert.deepEqual(checkProofs({ ...none, skipSale: true, skipLastSale: true }), { ok: false, missing: "stats" });
  assert.deepEqual(checkProofs({ ...allSkipped, lastSale: "x".repeat(301) }), { ok: false, missing: "lastSaleLong" });

  const zero = checkProofs(allSkipped);
  assert.ok(zero.ok && zero.count === 0);
  assert.equal(routeForProofs(0), "trial");

  const one = checkProofs({ ...allSkipped, saleUrl: "https://www.tiktok.com/@a/video/1" });
  assert.ok(one.ok && one.count === 1);
  const two = checkProofs({ ...allSkipped, saleShot: "mock://a.png", lastSale: "Lip oil, ~120" });
  assert.ok(two.ok && two.count === 2);
  const three = checkProofs({ ...none, saleUrl: "https://x.co/p", lastSale: "Serum, 40", statsShot: "mock://s.png" });
  assert.ok(three.ok && three.count === 3);
  for (const c of [1, 2, 3]) assert.equal(routeForProofs(c), "waitlist");

  // What they gave wins over a skip box ticked next to it.
  const both = checkProofs({ ...allSkipped, lastSale: "Candles, 30" });
  assert.ok(both.ok && both.count === 1);
  assert.equal(proofBadge(3), "proof: 3/3");
  assert.equal(proofBadge(0), "proof: 0/3");
  assert.equal(proofBadge(null), null);
  assert.equal(cleanProofUrl("tiktok.com/@me/video/9"), "https://tiktok.com/@me/video/9");
  assert.equal(cleanProofUrl("javascript:alert(1)"), null);
  assert.equal(cleanProofUrl("not a link"), null);
});

test("a trial only for a brand-new application with 0 proofs, under the daily cap", () => {
  assert.equal(trialAllowed({ proofCount: 0, newApplication: true, trialsToday: 0, maxPerDay: 25 }), true);
  assert.equal(trialAllowed({ proofCount: 1, newApplication: true, trialsToday: 0, maxPerDay: 25 }), false);
  assert.equal(trialAllowed({ proofCount: 0, newApplication: false, trialsToday: 0, maxPerDay: 25 }), false, "re-applying never mints a second code");
  assert.equal(trialAllowed({ proofCount: 0, newApplication: true, trialsToday: 25, maxPerDay: 25 }), false, "past the cap: the normal waitlist");
  assert.equal(trialAllowed({ proofCount: 0, newApplication: true, trialsToday: 999, maxPerDay: 0 }), true, "0 = no cap");
});

test("the 50% code: random, one use, their email only, 30 days, and the Shop now link applies it", async () => {
  const c = trialCode("TRIAL", Buffer.from([0, 1, 2, 3, 4, 5]));
  assert.equal(c, "TRIAL-ABCDEF");
  assert.match(trialCode(), /^TRIAL-[A-HJ-NP-Z2-9]{6}$/);
  assert.equal(trialShopUrl("TRIAL-ABCDEF"), "https://laurelbathhouse.com/discount/TRIAL-ABCDEF?redirect=%2Fcollections%2Ffull-size-bottles");

  const start = new Date("2026-12-10T18:00:00Z");
  const req = trialDiscountCreateRequest({ code: c, email: "a@example.com", percentOff: 0.5, startsAt: start, endsAt: new Date(start.getTime() + 30 * DAY), collectionId: "gid://shopify/Collection/1" }, "gid://shopify/Customer/7");
  const d = (req.variables as { basicCodeDiscount: Record<string, any> }).basicCodeDiscount;
  assert.equal(d.code, c);
  assert.equal(d.usageLimit, 1);
  assert.equal(d.appliesOncePerCustomer, true);
  assert.deepEqual(d.customerSelection, { customers: { add: ["gid://shopify/Customer/7"] } });
  assert.deepEqual(d.customerGets, { value: { percentage: 0.5 }, items: { collections: { add: ["gid://shopify/Collection/1"] } } });
  assert.equal(d.endsAt, "2027-01-09T18:00:00.000Z");
  // No customer could be set: still one use in total.
  const loose = (trialDiscountCreateRequest({ code: c, email: "a@example.com", percentOff: 0.5, startsAt: start, endsAt: start }, null).variables as { basicCodeDiscount: Record<string, any> }).basicCodeDiscount;
  assert.deepEqual(loose.customerSelection, { all: true });
  assert.equal(loose.usageLimit, 1);
  assert.deepEqual(loose.customerGets.items, { all: true });

  mockShopifyLog.length = 0;
  const r = await mockShopify.createTrialDiscount({ code: c, email: "a@example.com", percentOff: 0.5, startsAt: start, endsAt: start });
  assert.equal(r.mock, true);
  assert.deepEqual(mockShopifyLog, [{ op: "createTrialDiscount", detail: `${c}:a@example.com:0.5` }]);

  assert.equal(usedOwnTrialCode(["TRIAL-ABCDEF"], "trial-abcdef"), true, "their own 50% bottle is not a sale for them");
  assert.equal(usedOwnTrialCode(["JULES"], "TRIAL-ABCDEF"), false);
  assert.equal(usedOwnTrialCode(["TRIAL-ABCDEF"], null), false);

  const mail = buildTrialEmail({ code: c, shopUrl: trialShopUrl(c), accountUrl: "https://app.example/key/i/tok", trialUrl: trialScreenUrl("https://app.example/", "tok"), codeEndsAt: new Date("2027-01-09T00:00:00Z") });
  assert.match(mail.text, /TRIAL-ABCDEF/);
  assert.match(mail.text, /VIP List/);
  assert.match(mail.text, /key\/i\/tok/);
});

test("trial link screen: works → buy; used → into The Key (signed in) or sign in; revoked / expired / unknown → 'already in', never the waitlist", () => {
  assert.deepEqual(trialLinkView("ok", false), { show: "buy" });
  assert.deepEqual(trialLinkView("ok", true), { show: "buy" });
  assert.deepEqual(trialLinkView("used", true), { show: "redirect", to: "/key" });
  assert.deepEqual(trialLinkView("used", false), { show: "redirect", to: "/key/sign-in" });
  for (const st of ["revoked", "expired", "not_found"] as const) {
    assert.deepEqual(trialLinkView(st, true), { show: "already" });
    assert.deepEqual(trialLinkView(st, false), { show: "already" });
  }
  assert.equal(trialScreenUrl("https://key.laurelbathhouse.com/", "ab_C-1"), "https://key.laurelbathhouse.com/key/apply?done=trial&t=ab_C-1");
});

test("trial copy: step 3 does not say they are already on the VIP List; less '15%' on the screen", () => {
  const t = KEY_CONFIG.apply.trial;
  assert.equal(t.step3, "Make a sale within 30 days");
  assert.equal(t.step3Line, "Then you join the VIP List \u2014 every future drop sent to you free.");
  assert.doesNotMatch(t.step3Line, /you're on the VIP List/i);
  assert.equal(t.accountLine, "Your own link and code to share.");
  assert.match(t.accountButton, /earn \{rate\}/, "the step 2 button names the rate, filled in from config");
  assert.equal(withRate(t.accountButton), "Get your commission link and code: earn 15%", "before an account exists: the standard rate");
  const mail = buildTrialEmail({ code: "TRIAL-ABCDEF", shopUrl: null, accountUrl: "https://a.example/key/i/t", trialUrl: "https://a.example/key/apply?done=trial&t=t", codeEndsAt: null });
  for (const v of [mail.text, mail.html]) {
    assert.ok(v.includes("Make a sale within 30 days".toUpperCase()) || v.includes("Make a sale within 30 days"));
    assert.doesNotMatch(v, /You(&rsquo;|')re on the VIP List/);
  }
  assert.match(mail.html, /Then you join the VIP List/);
});

test("trial email: branded HTML with two real buttons (scent picker, account link), the code once; plain text says the same", () => {
  const code = "TRIAL-7KQ2MX";
  const trialUrl = trialScreenUrl("https://key.example", "tok_123456789012345");
  const accountUrl = "https://key.example/key/i/tok_123456789012345";
  const shopUrl = trialShopUrl(code);
  const mail = buildTrialEmail({ code, shopUrl, accountUrl, trialUrl, codeEndsAt: new Date("2027-01-09T20:00:00Z") });
  const t = KEY_CONFIG.apply.trial;
  assert.equal(mail.subject, t.emailSubject);
  // HTML: inline styles and tables, the two buttons are real links (the trial screen's URL has its & escaped).
  assert.match(mail.html, /^<!doctype html>/);
  assert.doesNotMatch(mail.html, /<style|class=/, "inline styles only");
  assert.match(mail.html, /role="presentation"/);
  const hrefs = [...mail.html.matchAll(/<a href="([^"]+)"[^>]*>([^<]+)<\/a>/g)].map((m) => [m[1].replace(/&amp;/g, "&"), m[2]]);
  assert.deepEqual(hrefs.find(([, label]) => label === "Pick your bottle \u2014 save $39"), [trialUrl, "Pick your bottle \u2014 save $39"]);
  assert.deepEqual(hrefs.find(([, label]) => label === "Get your commission link and code: earn 15%"), [accountUrl, "Get your commission link and code: earn 15%"]);
  assert.ok(hrefs.some(([h]) => h === shopUrl), "a small 'browse all bottles' link too");
  assert.equal(trialUrl, "https://key.example/key/apply?done=trial&t=tok_123456789012345");
  // The code is shown once in each version (step 1).
  const visible = mail.html.replace(/<head>[\s\S]*<\/head>/, "").replace(/<[^>]+>/g, " ");
  assert.equal(visible.split(code).length - 1, 1, "shown once in the HTML (links may carry it)");
  assert.equal(mail.text.replace(/https?:\/\/\S+/g, "").split(code).length - 1, 1, "shown once in the text, outside the links");
  assert.match(mail.html, /Saturday, January 9/);
  // Plain text: no HTML, the same three steps and both links.
  assert.doesNotMatch(mail.text, /<[a-z]/i);
  for (const s of ["1. ORDER YOUR BOTTLE", "2. START SELLING", "3. MAKE A SALE WITHIN 30 DAYS", trialUrl, accountUrl, "Pick your bottle \u2014 save $39:", "Get your commission link and code: earn 15%:"]) assert.ok(mail.text.includes(s), s);
  assert.ok(mail.text.indexOf(trialUrl) < mail.text.indexOf(accountUrl), "step 1 before step 2");
});

test("trial code missing: no false 'on its way' promise; the email asks them to reply (no retry exists)", () => {
  assert.equal(trialCodeMissingLine("email"), "Reply to this email and we'll send your code.");
  assert.doesNotMatch(trialCodeMissingLine("screen"), /on its way|shortly/);
  assert.equal(trialCodeMissingLine("email", true), "We'll email your code shortly.");
  const mail = buildTrialEmail({ code: null, shopUrl: null, accountUrl: "https://a.example/key/i/t", trialUrl: "https://a.example/key/apply?done=trial&t=t", codeEndsAt: null });
  assert.match(mail.text, /Reply to this email and we'll send your code\./);
  assert.match(mail.html, /Reply to this email and we&rsquo;ll send your code\./);
  assert.doesNotMatch(mail.html, /Pick your bottle/, "no buy button without a code");
  assert.doesNotMatch(mail.text + mail.html, /on its way/);
  assert.match(mail.html, /earn 15%/, "the account button is still there");
});

test("apply uploads: screenshots fit 1600px on the long edge (never enlarged); the whole form stays under the cap", () => {
  assert.deepEqual(fitWithin(1170, 2532), { width: 739, height: 1600 });
  assert.deepEqual(fitWithin(4032, 3024), { width: 1600, height: 1200 });
  assert.deepEqual(fitWithin(800, 600), { width: 800, height: 600 });
  assert.deepEqual(fitWithin(1600, 10), { width: 1600, height: 10 });
  const cap = KEY_CONFIG.apply.proofs.maxTotalUploadBytes;
  assert.ok(cap < 4_500_000, "under Vercel's request limit");
  assert.equal(uploadTooBig([1_000_000, 2_000_000], cap), false);
  assert.equal(uploadTooBig([2_000_000, 2_000_000], cap), true);
  assert.equal(uploadTooBig([], cap), false);
});

test("trial step 1: pick a bottle, buy in one click: cart permalink with the code, hand-kept list only", () => {
  const gid = "gid://shopify/ProductVariant/52936040513845";
  assert.equal(trialBuyUrl("TRIAL-D89JKG", gid), "https://laurelbathhouse.com/cart/52936040513845:1?discount=TRIAL-D89JKG&only=1");
  assert.equal(trialBuyUrl("TRIAL-D89JKG", "52936040513845", "shop.example"), "https://shop.example/cart/52936040513845:1?discount=TRIAL-D89JKG&only=1", "a bare number works too");
  assert.equal(trialBuyUrl("A B&C/?", gid), "https://laurelbathhouse.com/cart/52936040513845:1?discount=A%20B%26C%2F%3F&only=1", "the code is URL-encoded");
  assert.throws(() => trialBuyUrl("X", "gid://shopify/Product/1"), "only a product variant");
  assert.throws(() => trialBuyUrl("X", "12; drop"));

  assert.equal(variantNumber(gid), "52936040513845");
  assert.equal(variantNumber(" 123 "), "123");
  assert.equal(variantNumber("gid://shopify/Product/123"), null);
  assert.equal(variantNumber(""), null);
  assert.equal(variantNumber(null), null);

  // Only bottles on the hand-kept list (gid or number).
  assert.equal(trialBottle(gid)?.name, "Banana Hammock");
  assert.equal(trialBottle("52937487155509")?.name, "Rocket Man");
  assert.equal(trialBottle("gid://shopify/ProductVariant/1"), null);
  assert.equal(trialBottle("../../admin"), null);
  assert.equal(trialBottle(undefined), null);

  // The list: ten 50ml bottles, Banana Hammock first (the default), every one a real variant link.
  const bottles = KEY_CONFIG.trial.bottles;
  assert.equal(bottles.length, 10);
  assert.equal(bottles[0].name, "Banana Hammock");
  assert.equal(new Set(bottles.map((b) => b.variantId)).size, bottles.length, "no bottle twice");
  for (const b of bottles) assert.match(trialBuyUrl("C", b.variantId), /^https:\/\/laurelbathhouse\.com\/cart\/\d+:1\?discount=C&only=1$/);

  // Prices: $39 off, never below $0; whole dollars shown without cents.
  assert.equal(trialPriceCents(7_800, 3_900), 3_900);
  assert.equal(trialPriceCents(12_000, 3_900), 8_100);
  assert.equal(trialPriceCents(2_000, 3_900), 0);
  assert.equal(dollars(7_800), "$78");
  assert.equal(dollars(1_250), "$12.50");
  assert.equal(dollars(-5), "$0");

  const opts = trialBuyOptions("TRIAL-D89JKG");
  assert.deepEqual(opts[0], { name: "Banana Hammock", variantId: gid, label: "Banana Hammock", full: "$78", now: "$39", href: "https://laurelbathhouse.com/cart/52936040513845:1?discount=TRIAL-D89JKG&only=1" });
  const rocket = opts.find((o) => o.name === "Rocket Man");
  assert.equal(rocket?.label, "Rocket Man");
  assert.equal(rocket?.now, "$81");
  assert.equal(trialBuyOptions("C", [{ name: "Mini", variantId: "1", priceCents: 1_000 }], 3_900)[0].now, "$0");
});

test("VIP List: a trial member's credited sale inside 30 days of joining; not VIP members only", () => {
  const joined = new Date("2026-12-10T00:00:00Z");
  const w = vipWindow(joined);
  assert.equal(w.to.getTime() - w.from.getTime(), 30 * DAY);
  assert.equal(earnsVip({ vip: false, trialStartedAt: joined, bottlesInWindow: 1 }), true);
  assert.equal(daysLeftForVip(joined, new Date("2026-12-14T00:00:00Z")), 26);
  assert.equal(daysLeftForVip(joined, new Date("2027-02-01T00:00:00Z")), 0);
  assert.equal(earnsVip({ vip: false, trialStartedAt: joined, bottlesInWindow: 0 }), false);
  assert.equal(earnsVip({ vip: true, trialStartedAt: joined, bottlesInWindow: 3 }), false, "already VIP");
  assert.equal(earnsVip({ vip: false, trialStartedAt: null, bottlesInWindow: 3 }), false, "not a trial member (David removed them by hand)");
  const at = new Date("2026-12-12T00:00:00Z");
  assert.equal(showVipCelebration({ vip: true, vipSource: "first_sale", vipChangedAt: at }, new Date(at.getTime() + 2 * DAY)), true);
  assert.equal(showVipCelebration({ vip: true, vipSource: "first_sale", vipChangedAt: at }, new Date(at.getTime() + 20 * DAY)), false);
  // Owner decision (Dec 9 2026): added by the team shows the banner too ("You're on the VIP List."); VIP from the start or removed never does.
  assert.equal(showVipCelebration({ vip: true, vipSource: "team", vipChangedAt: at }, at), true);
  assert.equal(showVipCelebration({ vip: true, vipSource: null, vipChangedAt: at }, at), false);
  assert.equal(showVipCelebration({ vip: false, vipSource: "team_removed", vipChangedAt: at }, at), false);
});

test("VIP gates the free scent and the VIP box: a trial member sees them locked", () => {
  const trial = pathState({ scent: null, box: null, lifetimeBottles: 9, scentOffered: true, vip: false });
  assert.deepEqual(trial.scent, { state: "vip_locked" });
  assert.equal(trial.box.state, "locked", "even past the count, not before the VIP List");
  assert.equal(trial.vipLocked, true);
  assert.equal(trial.stops, 3);
  const full = pathState({ scent: null, box: null, lifetimeBottles: 9, scentOffered: true });
  assert.deepEqual(full.scent, { state: "pick" });
  assert.equal(full.box.state, "claim");
  assert.equal(full.vipLocked, false);
  // A request that already exists is never taken away.
  const kept = pathState({ scent: { status: "requested", scent: "E-Mochi" } as never, box: null, lifetimeBottles: 0, scentOffered: true, vip: false });
  assert.equal(kept.scent.state, "on_its_way");
});

test("use it or lose it: 30 days with no credited sale → pause; not retroactive; an un-pause gives a fresh 30 days", () => {
  const cfg = { enabled: true, days: 30, startsAt: "2026-12-09T00:00:00-08:00" };
  const release = new Date("2026-12-09T08:00:00Z");
  const old = { status: "active", joinedAt: new Date("2026-06-01T00:00:00Z") };
  // Joined long ago: the clock starts at the release, not at joining.
  assert.equal(salesClockStart(old, cfg.startsAt).getTime(), release.getTime());
  assert.equal(shouldPause(old, 0, new Date(release.getTime() + 29 * DAY), cfg), false, "not retroactive");
  assert.equal(shouldPause(old, 0, new Date(release.getTime() + 30 * DAY), cfg), true);
  assert.equal(shouldPause(old, 1, new Date(release.getTime() + 90 * DAY), cfg), false, "ever sold → never paused by this rule");
  // Joined after the release: 30 days from joining.
  const fresh = { status: "active", joinedAt: new Date("2026-12-20T00:00:00Z") };
  assert.equal(pauseDueAt(fresh, 30, cfg.startsAt).toISOString(), "2027-01-19T00:00:00.000Z");
  assert.equal(shouldPause(fresh, 0, new Date("2027-01-18T23:00:00Z"), cfg), false);
  assert.equal(shouldPause(fresh, 0, new Date("2027-01-19T00:00:00Z"), cfg), true);
  // Un-paused: a fresh 30 days from the un-pause.
  const back = { ...fresh, unpausedAt: new Date("2027-02-01T00:00:00Z") };
  assert.equal(shouldPause(back, 0, new Date("2027-02-20T00:00:00Z"), cfg), false);
  assert.equal(shouldPause(back, 0, new Date("2027-03-03T00:00:00Z"), cfg), true);
  // Only active members; switched off = nobody.
  assert.equal(shouldPause({ ...old, status: "onboarding" }, 0, new Date("2027-06-01T00:00:00Z"), cfg), false);
  assert.equal(shouldPause({ ...old, status: "paused" }, 0, new Date("2027-06-01T00:00:00Z"), cfg), false);
  assert.equal(shouldPause(old, 0, new Date("2027-06-01T00:00:00Z"), { ...cfg, enabled: false }), false);
  assert.equal(daysLeftToSell({ status: "active", joinedAt: new Date("2027-01-01T00:00:00Z") }, new Date("2027-01-21T00:00:00Z")), 10);
  assert.match(holdReasonLabel({ kind: "paused" }), /paused/);
  const mail = buildPauseEmail({ name: "Sam Rivers" });
  assert.match(mail.text, /^Sam,/);
  assert.match(mail.text, /30 days/);
});
