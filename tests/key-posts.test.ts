import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { codeStateAt } from "../src/lib/key/leak";
import { discountActivateRequest, discountEndsAtRequest, mockShopify, mockShopifyLog, parseDiscountMutation } from "../src/lib/key/adapters";
import {
  bestPost,
  canEndLink,
  canResumeLink,
  captionSnippet,
  comparePosts,
  ENDED_BY_MEMBER,
  mainIsBest,
  POST_STATE_LABEL,
  POSTS_MAX_SHOWN,
  POSTS_PAGE_SIZE,
  postDay,
  postLinkState,
  postsHeader,
  postsHref,
  postsLimit,
  postsView,
  receiptPath,
  reviewStage,
  reviewStepState,
  safePostUrl,
  type LinkLife,
} from "../src/lib/key/posts";

const NOW = new Date("2026-12-06T20:00:00Z");
const DAY = 86_400_000;
const at = (days: number) => new Date(NOW.getTime() + days * DAY);
const link = (v: Partial<LinkLife> = {}): LinkLife => ({ postNumber: 3, expiresAt: at(10), disabledAt: null, disabledReason: null, ...v });

test("a post's link is live, ended by you, ended, or expired", () => {
  assert.equal(postLinkState(link(), NOW), "live");
  assert.equal(postLinkState(link({ expiresAt: null }), NOW), "live");
  assert.equal(postLinkState(link({ expiresAt: at(-1) }), NOW), "expired");
  assert.equal(postLinkState(link({ expiresAt: NOW }), NOW), "expired"); // stops at the end moment, not after it
  assert.equal(postLinkState(link({ disabledAt: at(-2), disabledReason: ENDED_BY_MEMBER }), NOW), "ended_by_you");
  assert.equal(postLinkState(link({ disabledAt: at(-2), disabledReason: "disabled" }), NOW), "ended");
  assert.equal(postLinkState(link({ disabledAt: at(-2), disabledReason: "rotated" }), NOW), "ended");
  // Switched off wins over expired, whoever did it.
  assert.equal(postLinkState(link({ expiresAt: at(-1), disabledAt: at(-2), disabledReason: ENDED_BY_MEMBER }), NOW), "ended_by_you");
  assert.equal(postLinkState(null, NOW), "none");
  assert.deepEqual(POST_STATE_LABEL, { live: "Live", ended_by_you: "Ended by you", ended: "Ended", expired: "Expired", none: "No link" });
});

test("Live means exactly what the code rules mean by a code that still earns", () => {
  const cases = [link(), link({ expiresAt: null }), link({ expiresAt: at(-1) }), link({ expiresAt: NOW }), link({ disabledAt: at(-2), disabledReason: ENDED_BY_MEMBER }), link({ disabledAt: at(-2), disabledReason: "disabled" }), link({ disabledAt: NOW, disabledReason: "disabled" })];
  for (const c of cases) assert.equal(postLinkState(c, NOW) === "live", codeStateAt({ createdAt: at(-20), expiresAt: c.expiresAt, disabledAt: c.disabledAt }, NOW) === "active");
});

test("only a live per-post link can be ended; the main link never", () => {
  assert.equal(canEndLink(link(), NOW), true);
  assert.equal(canEndLink(link({ postNumber: null }), NOW), false); // the main link
  assert.equal(canEndLink(link({ postNumber: null, expiresAt: null }), NOW), false);
  assert.equal(canEndLink(link({ expiresAt: at(-1) }), NOW), false);
  assert.equal(canEndLink(link({ disabledAt: at(-1), disabledReason: ENDED_BY_MEMBER }), NOW), false);
  assert.equal(canEndLink(null, NOW), false);
});

test("Turn back on: only what you ended yourself, and only before the code's end date", () => {
  assert.equal(canResumeLink(link({ disabledAt: at(-1), disabledReason: ENDED_BY_MEMBER }), NOW), true);
  assert.equal(canResumeLink(link({ disabledAt: at(-1), disabledReason: ENDED_BY_MEMBER, expiresAt: null }), NOW), true);
  assert.equal(canResumeLink(link({ disabledAt: at(-1), disabledReason: ENDED_BY_MEMBER, expiresAt: at(-0.5) }), NOW), false);
  assert.equal(canResumeLink(link({ disabledAt: at(-1), disabledReason: "disabled" }), NOW), false); // switched off by Laurel Bath House
  assert.equal(canResumeLink(link({ disabledAt: at(-1), disabledReason: "rotated" }), NOW), false);
  assert.equal(canResumeLink(link({ disabledAt: at(-1), disabledReason: null }), NOW), false);
  assert.equal(canResumeLink(link({ postNumber: null, disabledAt: at(-1), disabledReason: ENDED_BY_MEMBER }), NOW), false);
  assert.equal(canResumeLink(link(), NOW), false); // nothing to turn on
  assert.equal(canResumeLink(null, NOW), false);
});

test("Best: most Bottles Sold first, then earned, then newest; Newest: by post", () => {
  const posts = [
    { postNumber: 1, bottles: 5, cashCents: 2_565 },
    { postNumber: 2, bottles: 0, cashCents: 0 },
    { postNumber: 3, bottles: 12, cashCents: 6_156 },
    { postNumber: 4, bottles: 5, cashCents: 2_000 },
    { postNumber: 5, bottles: 0, cashCents: 0 },
    { postNumber: 6, bottles: 5, cashCents: 2_565 },
  ];
  assert.deepEqual([...posts].sort(comparePosts("best")).map((p) => p.postNumber), [3, 6, 1, 4, 5, 2]);
  assert.deepEqual([...posts].sort(comparePosts("new")).map((p) => p.postNumber), [6, 5, 4, 3, 2, 1]);
  assert.equal(bestPost(posts)?.postNumber, 3);
  // Nothing sold anywhere: nobody is "Best".
  assert.equal(bestPost([{ postNumber: 1, bottles: 0, cashCents: 0 }, { postNumber: 2, bottles: 0, cashCents: 0 }]), null);
  assert.equal(bestPost([]), null);
  // A refund can take a post below zero; it never wins.
  assert.equal(bestPost([{ postNumber: 1, bottles: -1, cashCents: -513 }]), null);
});

test("the header adds up what is shown; bonuses count in All's Earned only, never as bottles", () => {
  const parts = { live: { bottles: 23, cashCents: 14_200 }, all: { bottles: 65, cashCents: 37_400 }, main: { bottles: 6, cashCents: 3_078 }, bonusCents: 10_000 };
  assert.deepEqual(postsHeader("live", parts), { bottles: 29, cashCents: 17_278 });
  assert.deepEqual(postsHeader("all", parts), { bottles: 71, cashCents: 50_478 });
  const none = { live: { bottles: 0, cashCents: 0 }, all: { bottles: 0, cashCents: 0 }, main: { bottles: 0, cashCents: 0 }, bonusCents: 0 };
  assert.deepEqual(postsHeader("all", none), { bottles: 0, cashCents: 0 });
});

test("the Main link takes Best only when it truly sold the most", () => {
  assert.equal(mainIsBest({ bottles: 31, cashCents: 16_587 }, { bottles: 12, cashCents: 6_156 }), true);
  assert.equal(mainIsBest({ bottles: 12, cashCents: 6_156 }, { bottles: 12, cashCents: 6_156 }), false); // a full tie goes to the post
  assert.equal(mainIsBest({ bottles: 12, cashCents: 7_000 }, { bottles: 12, cashCents: 6_156 }), true); // same bottles, earned more
  assert.equal(mainIsBest({ bottles: 3, cashCents: 99_999 }, { bottles: 12, cashCents: 6_156 }), false);
  assert.equal(mainIsBest({ bottles: 4, cashCents: 2_394 }, null), true); // no posts at all
  assert.equal(mainIsBest({ bottles: 0, cashCents: 0 }, null), false); // nothing sold: nobody is Best
  assert.equal(mainIsBest({ bottles: 0, cashCents: 0 }, { bottles: 0, cashCents: 0 }), false);
});

test("review steps follow the Submit tracker's rule", () => {
  const base = { anyPaid: false, bottles: 0, status: "draft", adFlag: null, anyLocked: false };
  assert.equal(reviewStage(base), 0);
  assert.equal(reviewStage({ ...base, anyLocked: true, status: "submitted" }), 1);
  assert.equal(reviewStage({ ...base, anyLocked: true, status: "submitted", adFlag: false }), 2);
  assert.equal(reviewStage({ ...base, anyLocked: true, status: "approved" }), 2);
  assert.equal(reviewStage({ ...base, anyLocked: true, status: "approved", bottles: 1 }), 3);
  assert.equal(reviewStage({ ...base, anyLocked: true, status: "approved", bottles: 1, anyPaid: true }), 4);
  assert.deepEqual([1, 2, 3, 4].map((s) => reviewStepState(s, 0)), ["next", "later", "later", "later"]);
  assert.deepEqual([1, 2, 3, 4].map((s) => reviewStepState(s, 1)), ["done", "next", "later", "later"]);
  assert.deepEqual([1, 2, 3, 4].map((s) => reviewStepState(s, 3)), ["done", "done", "now", "next"]);
  assert.deepEqual([1, 2, 3, 4].map((s) => reviewStepState(s, 4)), ["done", "done", "done", "done"]);
});

test("row words: the day is Pacific, captions are cut to a few words, only http links are links", () => {
  // 6:00 pm Pacific on Dec 6 is already Dec 7 in UTC.
  assert.equal(postDay(new Date("2026-12-07T02:00:00Z"), NOW), "Dec 6");
  assert.equal(postDay(new Date("2025-12-07T02:00:00Z"), NOW), "Dec 6, 2025");
  assert.equal(captionSnippet({ tiktok: { caption: "Blind sniff test on my roommate. Her face. #ad #lbhpartner" } }), "Blind sniff test on my…");
  assert.equal(captionSnippet({ instagram: { caption: "  Short one  " } }), "Short one");
  assert.equal(captionSnippet({ tiktok: { caption: "" }, instagram: { caption: "From Instagram" } }), "From Instagram");
  assert.equal(captionSnippet({ tiktok: { tags: ["#ad"] } }), null);
  assert.equal(captionSnippet(null), null);
  assert.ok((captionSnippet({ tiktok: { caption: "x".repeat(300) } }) ?? "").length <= 29);
  assert.equal(receiptPath("jules", 3), "/r/jules?p=3");
  assert.equal(safePostUrl("https://www.tiktok.com/@jules/video/1"), "https://www.tiktok.com/@jules/video/1");
  assert.equal(safePostUrl("javascript:alert(1)"), null);
  assert.equal(safePostUrl("tiktok.com/x"), null);
  assert.equal(safePostUrl(null), null);
});

test("the page URL only carries known values", () => {
  assert.deepEqual(postsView({}), { tab: "live", sort: "best", n: POSTS_PAGE_SIZE });
  assert.deepEqual(postsView({}, "all"), { tab: "all", sort: "best", n: POSTS_PAGE_SIZE });
  assert.deepEqual(postsView({ tab: "live" }, "all"), { tab: "live", sort: "best", n: POSTS_PAGE_SIZE });
  assert.deepEqual(postsView({ tab: "all", sort: "new", n: "40" }), { tab: "all", sort: "new", n: 40 });
  assert.deepEqual(postsView({ tab: "<script>", sort: "views", n: "-5" }), { tab: "live", sort: "best", n: POSTS_PAGE_SIZE });
  assert.equal(postsLimit("abc"), POSTS_PAGE_SIZE);
  assert.equal(postsLimit(21), 40); // whole pages
  assert.equal(postsLimit(10_000_000), POSTS_MAX_SHOWN);
  assert.equal(postsHref({}), "/key/posts");
  assert.equal(postsHref({ tab: "all", sort: "new", n: 40 }), "/key/posts?tab=all&sort=new&n=40");
  assert.equal(postsHref({ tab: "live", sort: "best", n: 20 }, { ended: "3" }), "/key/posts?tab=live&ended=3");
  assert.equal(postsHref({ tab: "all" }, {}, "#post-3"), "/key/posts?tab=all#post-3");
});

test("Shopify: turning a code back on, and putting its end date back", async () => {
  const id = "gid://shopify/DiscountCodeNode/7";
  const on = discountActivateRequest(id);
  assert.match(on.query, /discountCodeActivate\(id: \$id\)/);
  assert.deepEqual(on.variables, { id });
  // Shopify clears the end date when a code is activated again, so it is set back to the code's own end.
  const ends = new Date("2026-12-31T08:00:00Z");
  const end = discountEndsAtRequest(id, ends);
  assert.match(end.query, /discountCodeBasicUpdate\(id: \$id, basicCodeDiscount: \$basicCodeDiscount\)/);
  assert.deepEqual(end.variables, { id, basicCodeDiscount: { endsAt: "2026-12-31T08:00:00.000Z" } });
  assert.deepEqual(parseDiscountMutation({ data: { discountCodeActivate: { codeDiscountNode: { id }, userErrors: [] } } }, "discountCodeActivate"), { ok: true, id, message: "ok" });
  assert.equal(parseDiscountMutation({ data: { discountCodeBasicUpdate: { codeDiscountNode: null, userErrors: [{ field: ["id"], message: "Discount does not exist" }] } } }, "discountCodeBasicUpdate").ok, false);
  // The mock (always used in tests and while Shopify is not connected) only writes to its own log.
  const before = mockShopifyLog.length;
  const res = await mockShopify.reactivateDiscountCode(id, ends);
  assert.equal(res.ok && res.mock, true);
  assert.deepEqual(mockShopifyLog.slice(before), [{ op: "reactivateDiscountCode", detail: id }]);
});

test("My posts shows sales, never views, likes, reach or a percentage", () => {
  const dir = path.join(__dirname, "..", "src", "app", "(key)", "key", "posts");
  for (const f of ["page.tsx", "end-link.tsx"]) {
    const text = fs.readFileSync(path.join(dir, f), "utf8").replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
    // The words a creator can read: text between tags, and quoted strings.
    const words = [...text.matchAll(/>([^<>{}]+)</g), ...text.matchAll(/"([^"\n]*)"/g), ...text.matchAll(/`([^`]*)`/g)].map((m) => m[1]).join("\n");
    assert.doesNotMatch(words, /\b(views?|likes?|reach|impressions?|followers?)\b/i, f);
    assert.doesNotMatch(text, /pctLabel|\d\s*%|%\s*</, f);
    assert.doesNotMatch(text, /name="id"/, f);
  }
});
