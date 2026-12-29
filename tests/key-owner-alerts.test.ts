/**
 * Owner alerts (Dec 28 2026): an email to the owner when someone joins with an endcap pass and
 * when someone sends an in-store video in. Pure: a fake mailer, no network, no database.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildInStoreVideoAlert, buildPassJoinAlert, runOwnerAlert } from "../src/lib/key/owner-alerts";
import { alertGate, type AlertSwitches } from "../src/lib/key/quarter-alert";

const AT = new Date("2026-12-30T12:05:00-08:00");
const live: AlertSwitches = { mock: false, keyMock: false, emailOff: false, gmailConfigured: true, alertEmail: "", teamEmails: ["owner@example.com", "second@example.com"] };

function fakeMailer() {
  const sent: Array<{ to: string[]; subject: string; body: string }> = [];
  const lines: string[] = [];
  return { sent, lines, send: async (m: { to: string[]; subject: string; body: string }) => void sent.push(m), log: (l: string) => void lines.push(l) };
}

test("pass join alert: handle, email and time; one line each, nothing a creator typed can add a header line", () => {
  const m = buildPassJoinAlert({ handle: "@raefilms", email: "rae@example.com", at: AT, adminUrl: "https://key.example.com/key-admin/members" });
  assert.equal(m.subject, "The Key: @raefilms joined with an endcap pass");
  assert.match(m.body, /Handle: @raefilms/);
  assert.match(m.body, /Email: rae@example.com/);
  assert.match(m.body, /When: Wed, Dec 30, 12:05 PM PT/);
  assert.match(m.body, /Members: https:\/\/key\.example\.com\/key-admin\/members/);
  const odd = buildPassJoinAlert({ handle: "@x\r\nBcc: evil@example.com", email: null, at: AT });
  assert.ok(!/[\r\n]/.test(odd.subject));
  assert.match(odd.body, /Email: unknown/);
});

test("in-store video alert: store (endcap or not), file or link, video N of 5, and the review link", () => {
  const file = buildInStoreVideoAlert({ handle: "@lena", store: "Ulta #33 · Scottsdale, AZ", endcap: true, hasFile: true, postUrl: null, n: 2, max: 5, at: AT, reviewUrl: "https://key.example.com/key-admin/posts" });
  assert.equal(file.subject, "The Key: new in-store video from @lena");
  assert.match(file.body, /Store: Ulta #33 · Scottsdale, AZ \(endcap store\)/);
  assert.match(file.body, /Video: Uploaded file/);
  assert.match(file.body, /video 2 of 5/);
  assert.match(file.body, /Review it: https:\/\/key\.example\.com\/key-admin\/posts/);
  const link = buildInStoreVideoAlert({ handle: "@lena", store: "Ulta #151 · Fort Myers, FL", endcap: false, hasFile: false, postUrl: "https://tiktok.com/@lena/video/1", n: 7, max: 5, at: AT, reviewUrl: null });
  assert.match(link.body, /\(no endcap, shelf video\)/);
  assert.match(link.body, /Video: Post link: https:\/\/tiktok\.com\/@lena\/video\/1/);
  assert.match(link.body, /video 5 of 5/); // never "7 of 5"
  assert.match(link.body, /Review it in the Back Room, under Posts\./);
});

test("sending: goes to the owner (KEY_ALERT_EMAIL, else the first team email) through the mailer it is given", async () => {
  const mail = buildPassJoinAlert({ handle: "@rae", email: "rae@example.com", at: AT });
  const a = fakeMailer();
  assert.deepEqual(await runOwnerAlert({ gate: () => alertGate(live), send: a.send, log: a.log }, mail), { sent: true, to: 1 });
  assert.deepEqual(a.sent.map((m) => m.to), [["owner@example.com"]]);
  assert.equal(a.sent[0].subject, mail.subject);
  const b = fakeMailer();
  await runOwnerAlert({ gate: () => alertGate({ ...live, alertEmail: "one@example.com, two@example.com" }), send: b.send }, mail);
  assert.deepEqual(b.sent[0].to, ["one@example.com", "two@example.com"]);
  // The log line never carries an address.
  assert.ok(a.lines.every((l) => !l.includes("@example.com")));
});

test("nothing is sent in a test run, in mock mode, with email off or without Gmail, and that is not an error", async () => {
  const mail = buildInStoreVideoAlert({ handle: "@lena", store: "Ulta #33", endcap: true, hasFile: true, postUrl: null, n: 1, max: 5, at: AT, reviewUrl: null });
  for (const off of [{ mock: true }, { keyMock: true }, { emailOff: true }, { gmailConfigured: false }, { alertEmail: "not-an-email" }, { teamEmails: [] }] as Array<Partial<AlertSwitches>>) {
    const f = fakeMailer();
    const out = await runOwnerAlert({ gate: () => alertGate({ ...live, ...off }), send: f.send, log: f.log }, mail);
    assert.equal(out.sent, false, JSON.stringify(off));
    assert.equal(f.sent.length, 0);
    assert.equal(f.lines.length, 1);
  }
});

test("an alert can never break the creator's action: a mailer that throws, a gate that throws, a logger that throws", async () => {
  const mail = buildPassJoinAlert({ handle: "@rae", email: null, at: AT });
  const boom = async () => {
    throw new Error("gmail is down");
  };
  assert.deepEqual(await runOwnerAlert({ gate: () => alertGate(live), send: boom }, mail), { sent: false, reason: "gmail is down" });
  const badGate = () => {
    throw new Error("no env");
  };
  assert.deepEqual(await runOwnerAlert({ gate: badGate, send: boom }, mail), { sent: false, reason: "no env" });
  const f = fakeMailer();
  const out = await runOwnerAlert({ gate: () => alertGate(live), send: f.send, log: () => { throw new Error("log broke"); } }, mail);
  assert.deepEqual(out, { sent: true, to: 1 });
});
