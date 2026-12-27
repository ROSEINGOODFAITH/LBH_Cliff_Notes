/**
 * Audience check (Dec 26 2026): handle spelling, the Bearer-token gate and body validation on
 * /api/key/audience-checks. Nothing here reaches a database: every request below is turned away
 * (503 / 401 / 400) before the route would write.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { audienceBadge, audienceDetailLines, audiencePostSchema, checkAudienceAuth, dedupeChecks, needsAudienceCheck, normalizeHandle } from "../src/lib/key/audience";
import { isAwaitingDecision } from "../src/lib/key/waitlist-queue";

const TOKEN = "test-audience-token-0123456789";
const good = { handle: "@Jules.Smells ", rating: "green", reason: "2 of 10 commenters UGC" };

test("handles are trimmed, lose their leading @ and are lowercase", () => {
  assert.equal(normalizeHandle("  @Jules.Smells "), "jules.smells");
  assert.equal(normalizeHandle("@@MiXeD_case"), "mixed_case");
  assert.equal(normalizeHandle("plain"), "plain");
  assert.equal(normalizeHandle(" @ "), "");
  assert.equal(normalizeHandle(null), "");
  assert.equal(normalizeHandle(undefined), "");
});

test("the token gate: 503 when KEY_AUDIENCE_TOKEN is unset, 401 when wrong or missing, ok when it matches", () => {
  const off = checkAudienceAuth(`Bearer ${TOKEN}`, "");
  assert.equal(!off.ok && off.status, 503);
  for (const h of [null, "", "Bearer", "Bearer ", `Basic ${TOKEN}`, `Bearer ${TOKEN}x`, `Bearer ${TOKEN.slice(0, -1)}`, TOKEN]) {
    const r = checkAudienceAuth(h, TOKEN);
    assert.equal(!r.ok && r.status, 401, String(h));
  }
  assert.deepEqual(checkAudienceAuth(`Bearer ${TOKEN}`, TOKEN), { ok: true });
  assert.deepEqual(checkAudienceAuth(`bearer  ${TOKEN} `, TOKEN), { ok: true });
});

test("body validation: 1–50 checks, a known rating, a reason, a clean handle; platform defaults to tiktok", () => {
  const ok = audiencePostSchema.safeParse({ checks: [{ ...good, details: { videosChecked: 3 }, source: "Applicant" }] });
  assert.ok(ok.success);
  assert.deepEqual(ok.success && { ...ok.data.checks[0] }, { handle: "jules.smells", platform: "tiktok", rating: "green", reason: "2 of 10 commenters UGC", details: { videosChecked: 3 }, source: "applicant" });
  const bad = (v: unknown) => assert.equal(audiencePostSchema.safeParse(v).success, false, JSON.stringify(v).slice(0, 80));
  bad({});
  bad({ checks: [] });
  bad({ checks: Array.from({ length: 51 }, () => good) });
  bad({ checks: [{ ...good, rating: "blue" }] });
  bad({ checks: [{ ...good, reason: " " }] });
  bad({ checks: [{ ...good, handle: "@" }] });
  bad({ checks: [{ ...good, handle: "https://www.tiktok.com/@jules" }] });
  bad({ checks: [{ ...good, details: ["not", "an", "object"] }] });
  bad({ checks: [{ ...good, details: { notes: "x".repeat(5000) } }] });
  assert.ok(audiencePostSchema.safeParse({ checks: Array.from({ length: 50 }, () => good) }).success);
});

test("the same handle twice in one batch: the last one wins", () => {
  const p = audiencePostSchema.parse({ checks: [good, { ...good, handle: "JULES.SMELLS", rating: "red", reason: "8 of 10 UGC" }, { ...good, handle: "other" }] });
  const d = dedupeChecks(p.checks);
  assert.equal(d.length, 2);
  assert.equal(d.find((c) => c.handle === "jules.smells")?.rating, "red");
});

test("badges, details lines and the 30-day re-check", () => {
  assert.deepEqual(audienceBadge("green"), { icon: "🟢", label: "Real" });
  assert.deepEqual(audienceBadge("yellow"), { icon: "🟡", label: "Mixed" });
  assert.deepEqual(audienceBadge("red"), { icon: "🔴", label: "Likely pod" });
  assert.deepEqual(audienceBadge("unknown"), { icon: "⚪", label: "Couldn't check" });
  assert.deepEqual(audienceDetailLines({ notes: "two posts had 0 comments", ugcCommenterShare: 0.6, videosChecked: 5, repeatCommenters: ["a", "b"], extraThing: true }), [
    "Videos checked: 5",
    "UGC commenters: 60%",
    "Repeat commenters: a, b",
    "Notes: two posts had 0 comments",
    "Extra Thing: true",
  ]);
  assert.deepEqual(audienceDetailLines(null), []);
  const now = new Date("2026-12-26T12:00:00Z");
  assert.equal(needsAudienceCheck(null, now), true);
  assert.equal(needsAudienceCheck(new Date("2026-12-01T12:00:00Z"), now), false);
  assert.equal(needsAudienceCheck(new Date("2026-11-20T12:00:00Z"), now), true);
});

test("the unrated list uses the Waitlist page's rule: not joined, not approved / trial", () => {
  assert.equal(isAwaitingDecision({ status: "new", joined: false }), true);
  assert.equal(isAwaitingDecision({ status: "declined", joined: false }), true);
  assert.equal(isAwaitingDecision({ status: "invited", joined: false }), false);
  assert.equal(isAwaitingDecision({ status: "trial", joined: false }), false);
  assert.equal(isAwaitingDecision({ status: "new", joined: true }), false);
});

test("middleware lets the audience routes through without a Clerk session", () => {
  const src = readFileSync(new URL("../src/middleware.ts", import.meta.url), "utf8");
  assert.match(src, /"\/api\/key\/audience-checks\(\.\*\)"/);
});

test("the routes answer 503 / 401 / 400 before touching the database", async () => {
  const before = process.env.KEY_AUDIENCE_TOKEN;
  const { POST } = await import("../src/app/api/key/audience-checks/route");
  const { GET } = await import("../src/app/api/key/audience-checks/unrated/route");
  const post = (auth: string | null, body: string) =>
    POST(new Request("http://x/api/key/audience-checks", { method: "POST", headers: { "content-type": "application/json", ...(auth ? { authorization: auth } : {}) }, body }));
  try {
    delete process.env.KEY_AUDIENCE_TOKEN;
    assert.equal((await post(`Bearer ${TOKEN}`, JSON.stringify({ checks: [good] }))).status, 503);
    assert.equal((await GET(new Request("http://x/api/key/audience-checks/unrated", { headers: { authorization: `Bearer ${TOKEN}` } }))).status, 503);
    process.env.KEY_AUDIENCE_TOKEN = TOKEN;
    assert.equal((await post(null, JSON.stringify({ checks: [good] }))).status, 401);
    assert.equal((await post("Bearer nope", JSON.stringify({ checks: [good] }))).status, 401);
    assert.equal((await GET(new Request("http://x/api/key/audience-checks/unrated"))).status, 401);
    assert.equal((await post(`Bearer ${TOKEN}`, "not json")).status, 400);
    const r = await post(`Bearer ${TOKEN}`, JSON.stringify({ checks: [{ ...good, rating: "purple" }] }));
    assert.equal(r.status, 400);
    const j = (await r.json()) as { ok: boolean; issues: string[] };
    assert.equal(j.ok, false);
    assert.match(j.issues[0], /^checks\.0\.rating:/);
  } finally {
    if (before === undefined) delete process.env.KEY_AUDIENCE_TOKEN;
    else process.env.KEY_AUDIENCE_TOKEN = before;
  }
});
