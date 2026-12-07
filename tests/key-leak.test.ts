import { test } from "node:test";
import assert from "node:assert/strict";
import { codeEarnsCredit, codeExpiry, codeStateAt, couponSiteMatch, holdReasonLabel, isSpike, judgeAttribution, rotatedCode, spikeThreshold, spikeTimeline } from "../src/lib/key/leak";
import { KEY_CONFIG } from "../src/lib/key/config";

test("coupon sites are spotted in the referrer and landing URL", () => {
  assert.equal(couponSiteMatch("https://www.joinhoney.com/shop/laurel", null), "joinhoney");
  assert.equal(couponSiteMatch("https://www.retailmenot.com/view/laurelbathhouse.com", null), "retailmenot");
  assert.equal(couponSiteMatch("https://capitaloneshopping.com/s/x", null), "capitaloneshopping");
  assert.equal(couponSiteMatch("coupert.com", null), "coupert");
  assert.equal(couponSiteMatch("https://www.rakuten.com/", null), "rakuten");
  assert.equal(couponSiteMatch("https://slickdeals.net/f/123", null), "slickdeals");
  assert.equal(couponSiteMatch("https://www.coupons.com/x", null), "coupons.com");
  assert.equal(couponSiteMatch(null, "/?utm_source=honey&utm_medium=extension"), "honey");
  assert.equal(couponSiteMatch(null, "https://laurelbathhouse.com/discount/JULES?utm_source=RetailMeNot"), "retailmenot");
});

test("normal traffic is not a coupon site", () => {
  assert.equal(couponSiteMatch("https://www.tiktok.com/@jules", "/jules"), null);
  assert.equal(couponSiteMatch("https://www.instagram.com/", "/products/contact-sports?utm_source=ig"), null);
  assert.equal(couponSiteMatch("https://honeybee-shop.com/blog", null), null); // "honey" must be a whole label
  assert.equal(couponSiteMatch("https://www.google.com/search?q=laurel+bath+house+honey", null), null);
  assert.equal(couponSiteMatch(null, null), null);
  assert.equal(couponSiteMatch("not a url at all %%%", "%%%"), null);
});

test("spike threshold: multiple of the trailing 14-day average, with a floor", () => {
  const c = KEY_CONFIG.leakProtection;
  assert.deepEqual([c.trailingDays, c.spikeMultiplier, c.spikeMinDailyUses], [14, 3, 5]);
  assert.equal(spikeThreshold(0), 5); // quiet code → floor
  assert.equal(spikeThreshold(14), 5); // 1/day × 3 = 3 → floor wins
  assert.equal(spikeThreshold(42), 9); // 3/day × 3
  assert.equal(spikeThreshold(140), 30); // 10/day × 3
  assert.equal(isSpike(5, 0), false); // at the floor is still fine
  assert.equal(isSpike(6, 0), true);
  assert.equal(isSpike(30, 140), false);
  assert.equal(isSpike(31, 140), true);
});

test("link → credited automatically, whatever the referrer or code volume", () => {
  const v = judgeAttribution({ hasLink: true, hasCode: true, referrer: "https://joinhoney.com", codeOnlyUsesToday: 500, trailingCodeOnlyUses: 0 });
  assert.deepEqual(v, { credit: "credited", matchedBy: "link", reasons: [] });
});

test("code only → credited unless flagged", () => {
  assert.deepEqual(judgeAttribution({ hasLink: false, hasCode: true, referrer: "https://www.tiktok.com/", codeOnlyUsesToday: 2, trailingCodeOnlyUses: 10 }), { credit: "credited", matchedBy: "code", reasons: [] });
  assert.deepEqual(judgeAttribution({ hasLink: false, hasCode: true }), { credit: "credited", matchedBy: "code", reasons: [] });
});

test("code only from a coupon site → held", () => {
  const v = judgeAttribution({ hasLink: false, hasCode: true, referrer: "https://www.retailmenot.com/view/x", codeOnlyUsesToday: 1, trailingCodeOnlyUses: 0 });
  assert.equal(v.credit, "held");
  assert.deepEqual(v.reasons, [{ kind: "coupon_site", site: "retailmenot" }]);
  assert.match(holdReasonLabel(v.reasons[0]), /coupon site/);
});

test("code only during a spike → held (and both flags can stack)", () => {
  const v = judgeAttribution({ hasLink: false, hasCode: true, codeOnlyUsesToday: 6, trailingCodeOnlyUses: 0 });
  assert.equal(v.credit, "held");
  assert.deepEqual(v.reasons, [{ kind: "spike", usesToday: 6, threshold: 5 }]);
  const both = judgeAttribution({ hasLink: false, hasCode: true, landingSite: "/?utm_source=honey", codeOnlyUsesToday: 40, trailingCodeOnlyUses: 14 });
  assert.equal(both.reasons.length, 2);
});

test("no link and no live code → no credit at all", () => {
  assert.deepEqual(judgeAttribution({ hasLink: false, hasCode: false, referrer: "https://joinhoney.com" }), { credit: "none", matchedBy: null, reasons: [] });
});

test("per-code usage view shows where a spike starts", () => {
  const days = [
    { day: "2026-12-01", uses: 1 },
    { day: "2026-12-02", uses: 2 },
    { day: "2026-12-03", uses: 1 },
    { day: "2026-12-04", uses: 19 },
    { day: "2026-12-05", uses: 44 },
  ];
  const t = spikeTimeline(days);
  assert.equal(t.spikeStart, "2026-12-04");
  assert.deepEqual(t.days.map((d) => d.spike), [false, false, false, true, true]);
  assert.equal(spikeTimeline(days.slice(0, 3)).spikeStart, null);
});

const created = new Date("2026-12-01T12:00:00Z");

test("per-post codes expire 30 days after creation; the main code never does", () => {
  assert.equal(KEY_CONFIG.codes.perPostExpiryDays, 30);
  assert.equal(codeExpiry(created, 3)?.toISOString(), "2026-12-31T12:00:00.000Z");
  assert.equal(codeExpiry(created, null), null);
  const post = { createdAt: created, expiresAt: codeExpiry(created, 3) };
  assert.equal(codeStateAt(post, new Date("2026-12-31T11:59:59Z")), "active");
  assert.equal(codeStateAt(post, new Date("2026-12-31T12:00:00Z")), "expired");
  assert.equal(codeEarnsCredit({ createdAt: created, expiresAt: null }, new Date("2030-01-01T00:00:00Z")), true);
});

test("a disabled or rotated code stops earning credit from that moment", () => {
  const disabledAt = new Date("2026-12-10T15:00:00Z");
  const code = { createdAt: created, expiresAt: null, disabledAt };
  assert.equal(codeEarnsCredit(code, new Date("2026-12-10T14:59:59Z")), true); // order placed before the cutoff still counts
  assert.equal(codeEarnsCredit(code, disabledAt), false);
  assert.equal(codeStateAt(code, new Date("2026-12-11T00:00:00Z")), "disabled");
  // No live code and no link → the order is not credited.
  assert.equal(judgeAttribution({ hasLink: false, hasCode: codeEarnsCredit(code, new Date("2026-12-11T00:00:00Z")) }).credit, "none");
});

test("rotation issues a fresh, collision-free code", () => {
  let i = 0;
  const seq = [0, 0, 0.5, 0.99];
  const rand = () => seq[i++ % seq.length];
  assert.equal(rotatedCode("jules", null, new Set(["JULESAA"]), rand), "JULESNZ");
  assert.equal(rotatedCode("jules", 3, new Set(), () => 0), "JULESAA3");
  assert.match(rotatedCode("jules", null, new Set()), /^JULES[A-Z]{2}$/);
});
