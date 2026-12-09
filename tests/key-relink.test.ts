/**
 * Clerk relink rules (dev → production instance), with Clerk and the database
 * both mocked. Every id and email is invented.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { clerkUserExistsVia, isClerkNotFound, relinkByVerifiedEmail, type RelinkDeps } from "../src/lib/key/relink";
import { isTeamEmail, primaryEmailOf } from "../src/lib/clerk-email";

type Row = { id: string; clerkUserId: string | null; email: string | null };

function fake(rows: Row[], clerk: Record<string, "exists" | "gone" | "error">) {
  const calls = { clerk: [] as string[], swaps: [] as string[], logs: [] as string[] };
  const deps: RelinkDeps = {
    async findByEmail(email) {
      return rows.filter((r) => (r.email ?? "").trim().toLowerCase() === email).slice(0, 2).map(({ id, clerkUserId }) => ({ id, clerkUserId }));
    },
    async clerkUserExists(id) {
      calls.clerk.push(id);
      const s = clerk[id] ?? "gone";
      if (s === "error") throw Object.assign(new Error("boom"), { status: 500 });
      return s === "exists";
    },
    async swap(memberId, old, next) {
      calls.swaps.push(`${memberId}:${old}->${next}`);
      const r = rows.find((x) => x.id === memberId && x.clerkUserId === old);
      if (!r) return false;
      r.clerkUserId = next;
      return true;
    },
    log: (l) => calls.logs.push(l),
  };
  return { deps, calls, rows };
}

const NEW = "user_prod_new";
const user = (email: string | null, emailVerified = true) => ({ userId: NEW, email, emailVerified });

test("old dev login is gone (404): the one matching row is moved to the new id, case-insensitively", async () => {
  const f = fake([{ id: "m1", clerkUserId: "user_dev_old", email: "Jules@Example.com" }], { user_dev_old: "gone" });
  const out = await relinkByVerifiedEmail(user("jules@example.COM"), f.deps);
  assert.deepEqual(out, { kind: "relinked", memberId: "m1", previousClerkUserId: "user_dev_old" });
  assert.equal(f.rows[0].clerkUserId, NEW);
  assert.deepEqual(f.calls.clerk, ["user_dev_old"]);
  assert.ok(f.calls.logs.some((l) => l.includes("relinked member m1")));
  assert.ok(!f.calls.logs.join(" ").includes("@"), "the email is never logged");
});

test("a row with no Clerk id is relinked without asking Clerk", async () => {
  const f = fake([{ id: "m1", clerkUserId: null, email: "a@example.com" }], {});
  const out = await relinkByVerifiedEmail(user("a@example.com"), f.deps);
  assert.equal(out.kind, "relinked");
  assert.deepEqual(f.calls.clerk, []);
  assert.deepEqual(f.calls.swaps, ["m1:null->user_prod_new"]);
});

test("never relinks an unverified email or a login with no email", async () => {
  const f = fake([{ id: "m1", clerkUserId: null, email: "a@example.com" }], {});
  assert.deepEqual(await relinkByVerifiedEmail(user("a@example.com", false), f.deps), { kind: "skipped", reason: "unverified" });
  assert.deepEqual(await relinkByVerifiedEmail(user(null), f.deps), { kind: "skipped", reason: "no_email" });
  assert.deepEqual(await relinkByVerifiedEmail(user("   "), f.deps), { kind: "skipped", reason: "no_email" });
  assert.equal(f.rows[0].clerkUserId, null);
  assert.deepEqual(f.calls.swaps, []);
});

test("never relinks when two rows share the email", async () => {
  const f = fake(
    [
      { id: "m1", clerkUserId: null, email: "twin@example.com" },
      { id: "m2", clerkUserId: "user_dev_x", email: "TWIN@example.com" },
    ],
    {},
  );
  assert.deepEqual(await relinkByVerifiedEmail(user("twin@example.com"), f.deps), { kind: "skipped", reason: "ambiguous" });
  assert.deepEqual(f.calls.swaps, []);
  assert.deepEqual(f.calls.clerk, []);
});

test("no matching row: nothing happens", async () => {
  const f = fake([{ id: "m1", clerkUserId: null, email: "a@example.com" }], {});
  assert.deepEqual(await relinkByVerifiedEmail(user("b@example.com"), f.deps), { kind: "skipped", reason: "no_match" });
  assert.deepEqual(f.calls.swaps, []);
});

test("the old login still exists in this Clerk instance: no relink (someone else's live login)", async () => {
  const f = fake([{ id: "m1", clerkUserId: "user_live", email: "a@example.com" }], { user_live: "exists" });
  assert.deepEqual(await relinkByVerifiedEmail(user("a@example.com"), f.deps), { kind: "skipped", reason: "old_login_active" });
  assert.equal(f.rows[0].clerkUserId, "user_live");
});

test("Clerk errors other than 404: no relink", async () => {
  const f = fake([{ id: "m1", clerkUserId: "user_dev_old", email: "a@example.com" }], { user_dev_old: "error" });
  assert.deepEqual(await relinkByVerifiedEmail(user("a@example.com"), f.deps), { kind: "skipped", reason: "clerk_error" });
  assert.equal(f.rows[0].clerkUserId, "user_dev_old");
  assert.deepEqual(f.calls.swaps, []);
});

test("the guarded swap lost the race (row changed after the check): reported, not relinked", async () => {
  const f = fake([{ id: "m1", clerkUserId: "user_dev_old", email: "a@example.com" }], { user_dev_old: "gone" });
  f.deps.swap = async () => false;
  assert.deepEqual(await relinkByVerifiedEmail(user("a@example.com"), f.deps), { kind: "skipped", reason: "lost_race" });
  f.deps.swap = async () => {
    throw new Error("unique violation");
  };
  assert.deepEqual(await relinkByVerifiedEmail(user("a@example.com"), f.deps), { kind: "skipped", reason: "lost_race" });
});

test("clerkUserExistsVia: 404 = gone, success = exists, anything else throws", async () => {
  assert.equal(await clerkUserExistsVia(async () => ({ id: "x" }), "x"), true);
  assert.equal(await clerkUserExistsVia(async () => Promise.reject({ status: 404, errors: [{ code: "resource_not_found" }] }), "x"), false);
  await assert.rejects(clerkUserExistsVia(async () => Promise.reject({ status: 401 }), "x"));
  await assert.rejects(clerkUserExistsVia(async () => Promise.reject({ status: 429 }), "x"));
  await assert.rejects(clerkUserExistsVia(async () => Promise.reject(new Error("network")), "x"));
  assert.equal(isClerkNotFound({ status: 404 }), true);
  assert.equal(isClerkNotFound({ status: "404" }), false);
  assert.equal(isClerkNotFound(null), false);
});

test("primary email + team gate: by verified primary email only, case-insensitive, never by user id", () => {
  const verified = (emailAddress: string) => ({ primaryEmailAddress: { emailAddress, verification: { status: "verified" } } });
  const team = ["owner@example.com", "Second@Example.com"];
  assert.deepEqual(primaryEmailOf(verified(" Owner@Example.com ")), { email: "owner@example.com", verified: true });
  assert.deepEqual(primaryEmailOf({ primaryEmailAddress: { emailAddress: "a@example.com", verification: { status: "unverified" } } }), { email: "a@example.com", verified: false });
  assert.deepEqual(primaryEmailOf(null), { email: null, verified: false });
  assert.equal(isTeamEmail(verified("OWNER@example.com"), team), true);
  assert.equal(isTeamEmail(verified("second@example.com"), team), true);
  assert.equal(isTeamEmail(verified("stranger@example.com"), team), false);
  assert.equal(isTeamEmail({ primaryEmailAddress: { emailAddress: "owner@example.com", verification: { status: "unverified" } } }, team), false);
  assert.equal(isTeamEmail({ primaryEmailAddress: { emailAddress: "owner@example.com", verification: null } }, team), false);
  assert.equal(isTeamEmail({ primaryEmailAddress: null }, team), false);
});
