/**
 * Payout choice + the "your Ulta video is approved" email (Dec 29 2026). Pure: a fake mailer,
 * no network, no database. The database side is in tests/key-instore-approved-email-db.test.ts.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { KEY_CONFIG } from "../src/lib/key/config";
import { buildMime } from "../src/lib/gmail";
import { storeCreditValue } from "../src/lib/key/money";
import { PAYOUT_CHOSEN_KEY, judgePayoutChoice, maskPayoutHandle, payoutAdminLabel, payoutChoiceLabel, payoutState } from "../src/lib/key/payout-choice";
import { APPROVED_REPLY_LINE, approvedPayLine, approvedPayoutOptions, buildInStoreApprovedEmail, runInStoreApprovedEmail, type InStoreApprovedEmailInput } from "../src/lib/key/instore-approved-email";
import type { KeyEmailMessage, KeyEmailResult } from "../src/lib/key/adapters/email";

const NOW = new Date("2026-12-29T15:00:00-08:00");
const never = { payoutMethod: "store_credit", payoutHandle: null, verified: {} };
const base: InStoreApprovedEmailInput = { store: "Ulta #33 · Scottsdale, AZ", bonusCents: 25_000, payDaysAfterApproval: 1, payableOn: new Date("2026-12-30T15:00:00-08:00"), now: NOW, member: never, used: 2, max: 5, origin: "https://key.example.com" };

test("payout state: the untouched default is 'never chose'; a saved choice, a cash method or a handle on file is a choice", () => {
  assert.deepEqual(payoutState(never), { method: "store_credit", handle: null, chosen: false, needsChoice: true, why: "never_chose" });
  assert.equal(payoutState({ ...never, verified: { [PAYOUT_CHOSEN_KEY]: "2026-12-29T23:00:00.000Z" } }).needsChoice, false);
  assert.equal(payoutState({ ...never, verified: null }).why, "never_chose");
  assert.equal(payoutState({ payoutMethod: "store_credit", payoutHandle: "old@example.com" }).needsChoice, false); // had PayPal once, moved to credit
  assert.deepEqual(payoutState({ payoutMethod: "paypal", payoutHandle: "rae@example.com" }), { method: "paypal", handle: "rae@example.com", chosen: true, needsChoice: false, why: null });
  assert.equal(payoutState({ payoutMethod: "paypal", payoutHandle: null }).why, "no_handle");
  assert.equal(payoutState({ payoutMethod: "venmo", payoutHandle: "rae@example.com" }).why, "no_handle"); // an email can't be paid by Venmo
  assert.equal(payoutState({ payoutMethod: "venmo", payoutHandle: "@rae-films" }).needsChoice, false);
});

test("judging a choice: My Card's rules, and the payout page never saves a cash method with nowhere to send it", () => {
  const cur = { payoutMethod: "store_credit", payoutHandle: null };
  assert.deepEqual(judgePayoutChoice({ method: "paypal", handle: " rae@example.com ", current: cur, requireHandle: true }), { ok: true, method: "paypal", handle: "rae@example.com" });
  assert.deepEqual(judgePayoutChoice({ method: "paypal", handle: "not an email", current: cur }), { ok: false, error: "paypal" });
  assert.deepEqual(judgePayoutChoice({ method: "venmo", handle: "rae@example.com", current: cur }), { ok: false, error: "venmo" });
  assert.deepEqual(judgePayoutChoice({ method: "venmo", handle: "(555) 123-4567", current: cur, requireHandle: true }), { ok: true, method: "venmo", handle: "(555) 123-4567" });
  assert.deepEqual(judgePayoutChoice({ method: "venmo", handle: null, current: cur, requireHandle: true }), { ok: false, error: "missing" });
  // My Card (no requireHandle) keeps its old behaviour: nothing typed keeps what is on file, even nothing.
  assert.deepEqual(judgePayoutChoice({ method: "paypal", handle: null, current: cur }), { ok: true, method: "paypal", handle: null });
  // Store credit needs nothing typed and keeps a handle already on file.
  assert.deepEqual(judgePayoutChoice({ method: "store_credit", handle: "ignored", current: { payoutMethod: "paypal", payoutHandle: "rae@example.com" }, requireHandle: true }), { ok: true, method: "store_credit", handle: "rae@example.com" });
  // An unknown method keeps the current one; switching PayPal → Venmo with the old email left behind is refused on the payout page.
  assert.deepEqual(judgePayoutChoice({ method: "bitcoin", handle: null, current: { payoutMethod: "paypal", payoutHandle: "rae@example.com" } }), { ok: true, method: "paypal", handle: "rae@example.com" });
  assert.deepEqual(judgePayoutChoice({ method: "venmo", handle: null, current: { payoutMethod: "paypal", payoutHandle: "rae@example.com" }, requireHandle: true }), { ok: false, error: "venmo" });
});

test("labels: masked for an email to the creator, in full for the Back Room", () => {
  assert.equal(maskPayoutHandle("rae.films@example.com"), "rae.films@…");
  assert.equal(maskPayoutHandle("(555) 123-4567"), "phone ending 4567");
  assert.equal(maskPayoutHandle("rae-films"), "@rae-films");
  assert.equal(payoutChoiceLabel(never), null);
  assert.equal(payoutChoiceLabel({ payoutMethod: "paypal", payoutHandle: "rae@example.com" }), "PayPal · rae@…");
  assert.equal(payoutChoiceLabel({ ...never, verified: { [PAYOUT_CHOSEN_KEY]: "x" } }), "Laurel Bath House store credit (+25%)");
  assert.deepEqual(payoutAdminLabel(never), { text: "No payout method yet", warn: true });
  assert.deepEqual(payoutAdminLabel({ payoutMethod: "venmo", payoutHandle: null }), { text: "Venmo · no phone or @handle yet", warn: true });
  assert.deepEqual(payoutAdminLabel({ payoutMethod: "paypal", payoutHandle: "rae@example.com" }), { text: "PayPal · rae@example.com", warn: false });
});

test("the approval email: approved, the store, $250, paid 1 day after approval, three options with the right amounts", () => {
  const m = buildInStoreApprovedEmail(base);
  assert.equal(m.subject, "Your Ulta video is approved. $250 is yours.");
  for (const body of [m.text, m.html]) {
    assert.match(body, /Your video from Ulta #33 · Scottsdale, AZ is approved\./);
    assert.match(body, /paid 1 day after approval\./);
    assert.match(body, /Wednesday, December 30/);
    assert.match(body, /Pick how you want to be paid:/i);
    assert.ok(body.includes("https://key.example.com/key/payout?m=paypal"));
    assert.ok(body.includes("https://key.example.com/key/payout?m=venmo"));
    assert.ok(body.includes("https://key.example.com/key/payout?m=store_credit"));
    assert.ok(body.includes("$312.50")); // $250 + 25% in store credit
    assert.ok(body.includes("https://key.example.com/key/endcaps"));
    assert.ok(body.includes("https://key.example.com/key/details")); // Terms apply.
    assert.ok(!body.includes("Nothing to do"));
  }
  assert.match(m.text, /You can send up to 5 videos\. You've used 2 of 5\./);
  assert.ok(m.text.includes(APPROVED_REPLY_LINE));
  assert.match(m.html, /Or just reply to this email with your PayPal email or Venmo @handle/);
  assert.match(m.text, /Grow it together\. Split it together\.\n\nLaurel Bath House/);
});

test("the store credit amount is computed from the config, never typed in", () => {
  const opts = approvedPayoutOptions(20_000, "https://key.example.com");
  assert.deepEqual(opts.map((o) => o.worth), ["$200", "$200", "$250"]);
  assert.equal(storeCreditValue(25_000), Math.round(25_000 * (1 + KEY_CONFIG.payouts.storeCreditBonus)));
  assert.match(opts[2].note, new RegExp(`\\+${Math.round(KEY_CONFIG.payouts.storeCreditBonus * 100)}%`));
  assert.match(buildInStoreApprovedEmail({ ...base, bonusCents: 20_000 }).subject, /\$200 is yours/);
});

test("the current-method line: set → 'Nothing to do'; cash with nothing on file → asked where to send it", () => {
  const set = buildInStoreApprovedEmail({ ...base, member: { payoutMethod: "paypal", payoutHandle: "rae@example.com" } });
  assert.match(set.text, /You're set to PayPal · rae@…\. Nothing to do\./);
  assert.ok(!set.text.includes("rae@example.com")); // the full address is never put in the email
  assert.match(set.text, /Want to change it\? Tap one:/);
  assert.match(set.html, /your pick now/);
  const credit = buildInStoreApprovedEmail({ ...base, member: { ...never, verified: { [PAYOUT_CHOSEN_KEY]: "x" } } });
  assert.match(credit.text, /You're set to Laurel Bath House store credit \(\+25%\)\. Nothing to do\./);
  const empty = buildInStoreApprovedEmail({ ...base, member: { payoutMethod: "venmo", payoutHandle: null } });
  assert.match(empty.text, /We still need where to send it\. Pick how you want to be paid:/);
  assert.ok(!empty.text.includes("Nothing to do"));
});

test("timing comes from the video's own terms: week, normal, and already payable", () => {
  assert.equal(approvedPayLine({ payDaysAfterApproval: 1, payableOn: new Date("2026-12-30T15:00:00-08:00"), now: NOW }), "You're paid 1 day after approval. That's Wednesday, December 30.");
  assert.equal(approvedPayLine({ payDaysAfterApproval: null, payableOn: new Date("2026-12-31T10:00:00-08:00"), now: NOW }), `You're paid within ${KEY_CONFIG.inStoreVideo.payDaysAfterRequest} days of sending it in. That's Thursday, December 31.`);
  assert.equal(approvedPayLine({ payDaysAfterApproval: null, payableOn: new Date("2026-12-20T10:00:00-08:00"), now: NOW }), "It goes out with our next payout.");
  const last = buildInStoreApprovedEmail({ ...base, used: 5 });
  assert.match(last.text, /That's all 5 of your paid videos\. Thank you\./);
  assert.ok(!last.text.includes("/key/endcaps"));
  // A store name can't add a line.
  assert.ok(buildInStoreApprovedEmail({ ...base, store: "Ulta\r\nBcc: evil@example.com" }).text.split("\n").every((l) => !l.startsWith("Bcc:")));
});

function fake(result: KeyEmailResult | Error = { sent: true, ref: "m1" }) {
  const sent: KeyEmailMessage[] = [];
  const recorded: Array<{ sent: boolean }> = [];
  const lines: string[] = [];
  return {
    sent,
    recorded,
    lines,
    send: async (m: KeyEmailMessage) => {
      sent.push(m);
      if (result instanceof Error) throw result;
      return result;
    },
    record: async (o: { sent: boolean }) => void recorded.push(o),
    log: (l: string) => void lines.push(l),
  };
}

test("sending: once, to the creator, replies to the owner; never twice; never throws", async () => {
  const mail = buildInStoreApprovedEmail(base);
  const a = fake();
  assert.deepEqual(await runInStoreApprovedEmail({ to: "rae@example.com", replyTo: "owner@example.com", alreadySent: async () => false, send: a.send, record: a.record, log: a.log }, mail), { sent: true });
  assert.equal(a.sent.length, 1);
  assert.equal(a.sent[0].to, "rae@example.com");
  assert.equal(a.sent[0].replyTo, "owner@example.com");
  assert.deepEqual(a.recorded, [{ sent: true }]);
  assert.ok(a.lines.every((l) => !l.includes("@example.com"))); // no address in the log

  const again = fake();
  assert.deepEqual(await runInStoreApprovedEmail({ to: "rae@example.com", alreadySent: async () => true, send: again.send, record: again.record }, mail), { sent: false, reason: "Already sent for this video." });
  assert.equal(again.sent.length, 0);
  assert.equal(again.recorded.length, 0);

  const none = fake();
  assert.equal((await runInStoreApprovedEmail({ to: null, alreadySent: async () => false, send: none.send, record: none.record }, mail)).sent, false);
  assert.equal(none.sent.length, 0);

  const boom = fake(new Error("Gmail 500 for rae@example.com"));
  const out = await runInStoreApprovedEmail({ to: "rae@example.com", alreadySent: async () => false, send: boom.send, record: async () => { throw new Error("db down"); }, log: () => { throw new Error("logger down"); } }, mail);
  assert.deepEqual(out, { sent: false, reason: "The email could not be sent." });

  const off = fake({ sent: false, reason: "Email is off while tests run." });
  assert.deepEqual(await runInStoreApprovedEmail({ to: "rae@example.com", alreadySent: async () => false, send: off.send, record: off.record }, mail), { sent: false, reason: "Email is off while tests run." });
  assert.deepEqual(off.recorded, [{ sent: false, reason: "Email is off while tests run." }]);
});

test("the mailer: Reply-To is a header in both the plain and the HTML message, and can't smuggle a second header", () => {
  const plain = buildMime({ to: "rae@example.com", subject: "Hi", body: "x", replyTo: "owner@example.com" }, "me");
  assert.match(plain, /\r\nReply-To: owner@example\.com\r\n/);
  const html = buildMime({ to: "rae@example.com", subject: "Hi", body: "x", html: "<p>x</p>", replyTo: "owner@example.com\r\nBcc: evil@example.com" }, "sender@example.com", "b");
  assert.match(html, /\r\nReply-To: owner@example\.com Bcc: evil@example\.com\r\n/);
  assert.ok(!/\r\nBcc:/.test(html));
  assert.ok(!/Reply-To/.test(buildMime({ to: "rae@example.com", subject: "Hi", body: "x" }, "me")));
});
