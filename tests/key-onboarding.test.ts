/**
 * Link-first onboarding, the pure parts (Dec 9 2026): the ship draft that keeps
 * typed address fields when the scent form is sent back, the trial code card on
 * Home, and the screen's own wiring (a real "Skip for now" button, no "Your path"
 * step, the member number shown once). DB + server action flow: key-onboarding-db.test.ts.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { decodeShipDraft, encodeShipDraft, isShipDraftError, shipForForm, trialCodeCard } from "../src/lib/key/onboarding";
import { KEY_CONFIG } from "../src/lib/key/config";

const DAY = 86_400_000;
const M = "11111111-1111-4111-8111-111111111111";

test("ship draft: what was typed comes back for the same member only; junk and other members get nothing", () => {
  const raw = encodeShipDraft({ memberId: M, scent: "E-Mochi", ship: { name: "Jules Marin", address1: "12 Palm Ave", address2: null, city: "Van Nuys", province: "CA", zip: "", country: "US" } });
  assert.match(raw, /^[A-Za-z0-9_-]+$/, "cookie-safe");
  const back = decodeShipDraft(raw, M);
  assert.deepEqual(back, { memberId: M, scent: "E-Mochi", ship: { name: "Jules Marin", address1: "12 Palm Ave", city: "Van Nuys", province: "CA", country: "US" } });
  assert.equal(decodeShipDraft(raw, "22222222-2222-4222-8222-222222222222"), null, "another member's draft is never shown");
  assert.equal(decodeShipDraft("not-base64-json", M), null);
  assert.equal(decodeShipDraft(undefined, M), null);
  // Long fields are cut so the cookie stays small.
  const long = decodeShipDraft(encodeShipDraft({ memberId: M, scent: null, ship: { address1: "x".repeat(5_000) } }), M);
  assert.equal(long?.ship.address1?.length, 200);
});

test("ship draft: the typed fields win over what is on file; empty typed fields show empty (not the old ones); name falls back", () => {
  const onFile = { name: "Jules", address1: "1 Old St", city: "Old Town", province: "NY", zip: "10001", country: "US" };
  assert.deepEqual(shipForForm(onFile, null), onFile, "no draft: the address on file as it is");
  const draft = decodeShipDraft(encodeShipDraft({ memberId: M, scent: null, ship: { address1: "12 Palm Ave", city: "Van Nuys" } }), M);
  assert.deepEqual(shipForForm(onFile, draft), { name: "Jules", address1: "12 Palm Ave", address2: null, city: "Van Nuys", province: null, zip: null, country: "US" });
  assert.deepEqual(shipForForm(null, draft), { name: null, address1: "12 Palm Ave", address2: null, city: "Van Nuys", province: null, zip: null, country: "US" });
  // Only a sent-back scent / address form reads it.
  assert.equal(isShipDraftError("address"), true);
  assert.equal(isShipDraftError("scent"), true);
  assert.equal(isShipDraftError("scentaddress"), true);
  assert.equal(isShipDraftError("paypal"), false);
  assert.equal(isShipDraftError(undefined), false);
});

test("trial code card: shown while the code is unused and not expired; never for a VIP member", () => {
  const now = new Date("2026-12-10T12:00:00Z");
  const trial = { vip: false, trialCode: "TRIAL-7KQ2MX", trialStartedAt: new Date("2026-12-09T12:00:00Z"), verified: { email: true } };
  const ends = new Date("2027-01-08T12:00:00Z");
  assert.deepEqual(trialCodeCard(trial, ends, now), { code: "TRIAL-7KQ2MX", endsAt: ends });
  assert.equal(trialCodeCard(trial, new Date(now.getTime() - 1), now), null, "expired");
  assert.equal(trialCodeCard({ ...trial, verified: { trialCodeUsed: true } }, ends, now), null, "used");
  assert.equal(trialCodeCard({ ...trial, vip: true }, ends, now), null, "on the VIP List");
  assert.equal(trialCodeCard({ ...trial, trialCode: null }, ends, now), null, "no code");
  // No end date on file: trialStartedAt + codeDays.
  assert.deepEqual(trialCodeCard(trial, null, now)?.endsAt, new Date(trial.trialStartedAt.getTime() + KEY_CONFIG.trial.codeDays * DAY));
  assert.equal(trialCodeCard(trial, null, new Date(trial.trialStartedAt.getTime() + (KEY_CONFIG.trial.codeDays + 1) * DAY)), null);
  assert.equal(KEY_CONFIG.onboardingCopy.trialCodeTitle.replace("{amount}", "$39"), "Your $39 code");
});

test("the onboarding screen: link first, a real Skip for now button, no Your path step, the member number once", () => {
  const page = readFileSync("src/app/(key)/key/onboarding/page.tsx", "utf8");
  // "Skip for now" is a submit button of its own (skip=1) that skips the browser's required checks: one tap.
  assert.match(page, /<button type="submit" name="skip" value="1" formNoValidate/);
  assert.doesNotMatch(page, /type="checkbox" name="skip"/, "no checkbox under Continue any more");
  assert.equal(KEY_CONFIG.onboardingCopy.skipScent, "Skip for now");
  // The scent form asks for what the server needs before sending.
  assert.match(page, /<ScentCards [^>]*required/);
  assert.match(page, /<ShipToBlock [^>]*required/);
  // No "Your path" step and no path stops on onboarding: Home has the path strip.
  assert.doesNotMatch(page, /Your <span className="k-it">path\.<\/span>/);
  assert.doesNotMatch(page, /PathStops/);
  // The link screen: link and code, each with its own Copy.
  assert.match(page, /Here&apos;s your link <span className="k-it">and code\.<\/span>/);
  assert.match(page, /label="Copy link"/);
  assert.match(page, /label="Copy code"/);
  // The member number is shown once (it was three times: the cap, the key engraving and a "Member" column).
  assert.equal((page.match(/\{no\}/g) ?? []).length, 1);
  assert.doesNotMatch(page, /no=\{no\}/);
});

test("the actions keep what was typed when the scent form is sent back (onboarding and My Card)", () => {
  const actions = readFileSync("src/app/(key)/key/actions.ts", "utf8");
  const body = (name: string) => actions.slice(actions.indexOf(`export async function ${name}`), actions.indexOf("\n}\n", actions.indexOf(`export async function ${name}`)));
  for (const name of ["onboardScentAction", "pickScentAction"]) {
    const fn = body(name);
    assert.match(fn, /keepShipDraft\(member\.id, scent, shipTo\)/, `${name} saves the typed fields before it redirects`);
    assert.doesNotMatch(fn, /redirect\(`[^`]*&scent=/, `${name} no longer puts only the scent in the URL`);
  }
});
