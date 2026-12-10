import { test } from "node:test";
import assert from "node:assert/strict";
import { inviteProblemView } from "@/lib/key/invite-landing";

const SIGN_IN = "/key/sign-in";

test("a used Key is friendly and leads to Sign in (the link is often opened in another browser)", () => {
  for (const waitlistKey of [true, false]) {
    const v = inviteProblemView("used", { waitlistKey });
    assert.equal(`${v.lead} ${v.italic}`, "This Key is already yours.");
    assert.equal(v.primary.label, "Sign in");
    assert.equal(v.primary.href, SIGN_IN);
    assert.equal(v.secondary.href, "/key/apply");
  }
});

test("an expired waitlist or trial Key: apply again with the same email, sign in as the small link", () => {
  const v = inviteProblemView("expired", { waitlistKey: true });
  assert.equal(`${v.lead} ${v.italic}`, "This link expired.");
  assert.equal(v.body, "Apply again with the same email and we'll send a fresh one.");
  assert.equal(v.primary.href, "/key/apply");
  assert.equal(v.secondary.href, SIGN_IN);
});

test("a replaced waitlist Key keeps its words and adds Sign in", () => {
  const v = inviteProblemView("revoked", { waitlistKey: true });
  assert.equal(v.body, "That Key was replaced by a newer one. Open the latest email from us.");
  assert.equal(v.primary.href, SIGN_IN);
});

test("everything else keeps the waitlist button, with Sign in beside it", () => {
  for (const validity of ["expired", "revoked", "not_found", "malformed", "something_new"]) {
    const v = inviteProblemView(validity, { waitlistKey: false });
    assert.equal(v.primary.label, "Join the waitlist", validity);
    assert.equal(v.secondary.href, SIGN_IN, validity);
    assert.match(v.body, /Ask whoever sent it for a fresh one, or join the waitlist\.$/);
  }
  assert.match(inviteProblemView("expired", { waitlistKey: false }).body, /^That Key expired\. Keys last 7 days\./);
  assert.match(inviteProblemView("something_new", { waitlistKey: false }).body, /^We couldn't find that Key\./);
});

test("no state leaves someone with an account only the waitlist", () => {
  for (const validity of ["used", "expired", "revoked", "not_found", "malformed"])
    for (const waitlistKey of [true, false]) {
      const v = inviteProblemView(validity, { waitlistKey });
      assert.ok([v.primary.href, v.secondary.href].includes(SIGN_IN), `${validity}/${waitlistKey}`);
    }
});
