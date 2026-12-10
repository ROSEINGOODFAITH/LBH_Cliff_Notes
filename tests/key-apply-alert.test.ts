/**
 * The "new application" alert to David (apply-alert.ts): which apply outcomes
 * alert, the off switches, the message (subject, body, escaping) and the send
 * flow (never throws, failures counted, nothing personal in the log).
 * Pure: no DB, no Gmail. The mailer is a fake that only records.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { KEY_CONFIG } from "../src/lib/key/config";
import {
  APPLY_ALERT_KINDS,
  applyAlertCounts,
  applyAlertDue,
  applyAlertGate,
  applyAlertGateNow,
  buildApplyAlert,
  profileLink,
  runApplyAlert,
  waitlistLink,
  type ApplyAlertDeps,
  type ApplyAlertInput,
  type ApplyAlertSwitches,
} from "../src/lib/key/apply-alert";
import type { KeyEmailMessage } from "../src/lib/key/adapters/email";

const base: ApplyAlertInput = {
  name: "Jules Rivera",
  email: "jules@example.com",
  handle: "jules",
  platform: "tiktok",
  proofCount: 2,
  proofUrl: "https://www.tiktok.com/@jules/video/123",
  trial: false,
  origin: "https://key.laurelbathhouse.com",
};

/* ------------------------------------------------------------------ when */

test("only a brand-new application alerts: added and trial; every repeat outcome sends nothing", () => {
  assert.deepEqual([...APPLY_ALERT_KINDS], ["added", "trial"]);
  assert.equal(applyAlertDue("added"), true);
  assert.equal(applyAlertDue("trial"), true);
  for (const kind of ["updated", "already", "joined", "approved", "", "ADDED", "something-new"]) assert.equal(applyAlertDue(kind), false, kind);
});

/* ------------------------------------------------------------------ what */

test("subject: New Creator Army application: @handle", () => {
  assert.equal(buildApplyAlert(base).subject, "New Creator Army application: @jules");
  assert.equal(buildApplyAlert({ ...base, handle: "@@Jules.Rivera_" }).subject, "New Creator Army application: @Jules.Rivera_");
  // Whatever reaches the builder, the subject stays one clean line.
  assert.equal(buildApplyAlert({ ...base, handle: "ju\r\nBcc: x@y.z" }).subject, "New Creator Army application: @juBccxy.z");
  assert.equal(buildApplyAlert({ ...base, handle: "" }).subject, "New Creator Army application");
});

test("body: name, email, handle with platform and profile link, proofs, proof link, trial, and the Waitlist link", () => {
  const { text, html } = buildApplyAlert(base);
  assert.equal(
    text,
    [
      "New Creator Army application",
      "",
      "Name: Jules Rivera",
      "Email: jules@example.com",
      "Handle: @jules on TikTok",
      "Profile: https://www.tiktok.com/@jules",
      "Proofs: 2 of 3",
      "Proof link: https://www.tiktok.com/@jules/video/123",
      "Trial: No. Waiting on the Waitlist for you.",
      "",
      "Review it on the Waitlist: https://key.laurelbathhouse.com/key-admin/waitlist",
      "",
      "Sent by The Key each time a new creator applies. Applying again does not send another.",
      "",
    ].join("\n"),
  );
  assert.match(html, /href="https:\/\/key\.laurelbathhouse\.com\/key-admin\/waitlist"/);
  assert.match(html, /href="https:\/\/www\.tiktok\.com\/@jules"/);
  assert.match(html, /href="https:\/\/www\.tiktok\.com\/@jules\/video\/123"/);
  assert.match(html, /2 of 3/);

  const ig = buildApplyAlert({ ...base, platform: "instagram", handle: "jules.r", proofCount: 0, proofUrl: null, trial: true });
  assert.match(ig.text, /^Handle: @jules\.r on Instagram$/m);
  assert.match(ig.text, /^Profile: https:\/\/www\.instagram\.com\/jules\.r\/$/m);
  assert.match(ig.text, /^Proofs: 0 of 3$/m);
  assert.match(ig.text, /^Proof link: none$/m);
  assert.match(ig.text, /^Trial: Yes\. They skipped the proofs and started the trial\.$/m);
  assert.match(ig.text, /^Name: Jules Rivera$/m);
  assert.equal(buildApplyAlert({ ...base, name: null }).text.includes("Name: (not given)"), true);
  assert.equal(buildApplyAlert({ ...base, name: "   " }).text.includes("Name: (not given)"), true);
});

test("proof count is shown as 0 to 3, whatever comes in", () => {
  assert.match(buildApplyAlert({ ...base, proofCount: 7 }).text, /^Proofs: 3 of 3$/m);
  assert.match(buildApplyAlert({ ...base, proofCount: -1 }).text, /^Proofs: 0 of 3$/m);
  assert.match(buildApplyAlert({ ...base, proofCount: Number.NaN }).text, /^Proofs: 0 of 3$/m);
});

test("escaping: anything the applicant typed is text in the HTML, never markup or a link", () => {
  const nasty = buildApplyAlert({
    ...base,
    name: `<script>alert("x")</script> & <b>Co</b> 'Q'`,
    email: `a"><img src=x onerror=alert(1)>@x.co`,
    proofUrl: `https://evil.example/"><script>alert(1)</script>`,
  });
  assert.doesNotMatch(nasty.html, /<script>/i);
  assert.doesNotMatch(nasty.html, /<img/i);
  assert.doesNotMatch(nasty.html, /<b>Co<\/b>/);
  assert.match(nasty.html, /&lt;script&gt;alert\(&quot;x&quot;\)&lt;\/script&gt; &amp; &lt;b&gt;Co&lt;\/b&gt; &#39;Q&#39;/);
  assert.match(nasty.html, /a&quot;&gt;&lt;img src=x onerror=alert\(1\)&gt;@x\.co/);
  assert.match(nasty.html, /href="https:\/\/evil\.example\/&quot;&gt;&lt;script&gt;/);
  // The plain-text version keeps the words as typed (mail apps show it as text).
  assert.match(nasty.text, /^Name: <script>alert\("x"\)<\/script> & <b>Co<\/b> 'Q'$/m);

  // A link that is not http(s) is never made a link (or shown as one).
  for (const bad of ["javascript:alert(1)", "data:text/html,hi", "//evil.example/x", "ftp://x.example/a"]) {
    const m = buildApplyAlert({ ...base, proofUrl: bad });
    assert.match(m.text, /^Proof link: none$/m, bad);
    assert.equal(m.html.includes(bad), false, bad);
  }
});

test("a name or email with line breaks cannot add lines to the email", () => {
  const m = buildApplyAlert({ ...base, name: "Jules\nTrial: Yes\r\nProofs: 3 of 3\u2028x\u0000y", email: "j@x.co\nBcc: a@b.c" });
  assert.match(m.text, /^Name: Jules Trial: Yes Proofs: 3 of 3 x y$/m);
  assert.match(m.text, /^Email: j@x\.co Bcc: a@b\.c$/m);
  assert.equal(m.text.split("\n").filter((l) => l.startsWith("Trial:")).length, 1);
  assert.equal(m.text.split("\n").filter((l) => l.startsWith("Proofs:")).length, 1);
  // Long names are cut short.
  assert.ok(buildApplyAlert({ ...base, name: "x".repeat(5_000) }).text.split("\n")[2].length <= "Name: ".length + 120);
});

test("links: profile per platform, Waitlist from the app's address (or plain words when it is unknown)", () => {
  assert.equal(profileLink("jules", "tiktok"), "https://www.tiktok.com/@jules");
  assert.equal(profileLink("@jules", "instagram"), "https://www.instagram.com/jules/");
  assert.equal(profileLink("", "tiktok"), null);
  assert.equal(waitlistLink("https://key.laurelbathhouse.com/"), "https://key.laurelbathhouse.com/key-admin/waitlist");
  assert.equal(waitlistLink(null), null);
  assert.equal(waitlistLink("not a url"), null);
  const m = buildApplyAlert({ ...base, origin: null });
  assert.match(m.text, /^Review it on the Waitlist: open the app and go to \/key-admin\/waitlist$/m);
  assert.doesNotMatch(m.text, /undefined|null/);
  assert.doesNotMatch(m.html, /undefined|href="null"/);
});

/* ------------------------------------------------------------- the gate */

const on: ApplyAlertSwitches = { enabled: true, emailOffReason: null, setting: undefined, fallback: "david@un8brands.com" };

test("the alert goes to david@un8brands.com by default, from config; KEY_APPLY_ALERT_EMAIL overrides it", () => {
  assert.equal(KEY_CONFIG.applyAlert.to, "david@un8brands.com");
  assert.equal(KEY_CONFIG.applyAlert.enabled, true);
  assert.deepEqual(applyAlertGate(on), { ok: true, to: ["david@un8brands.com"] });
  assert.deepEqual(applyAlertGate({ ...on, setting: "  " }), { ok: true, to: ["david@un8brands.com"] });
  assert.deepEqual(applyAlertGate({ ...on, setting: "a@x.co, b@x.co" }), { ok: true, to: ["a@x.co", "b@x.co"] });
  const bad = applyAlertGate({ ...on, setting: "not-an-email-person" });
  assert.equal(bad.ok, false);
  assert.equal(!bad.ok && bad.reason.includes("not-an-email-person"), false); // never echoes what was typed
});

test("gate: off when the config switch is off or Key email is off (the reason is passed through)", () => {
  assert.deepEqual(applyAlertGate({ ...on, enabled: false }), { ok: false, reason: "the apply alert is switched off in the config" });
  assert.deepEqual(applyAlertGate({ ...on, emailOffReason: "Gmail isn't connected on this site." }), { ok: false, reason: "Gmail isn't connected on this site." });
});

const GMAIL = { GMAIL_CLIENT_ID: "id", GMAIL_CLIENT_SECRET: "secret", GMAIL_REFRESH_TOKEN: "refresh" };
function withEnv(vars: Record<string, string | undefined>, fn: () => void) {
  const keys = ["NODE_ENV", "KEY_MOCK", "KEY_EMAIL", "MOCK", "KEY_APPLY_ALERT_EMAIL", ...Object.keys(GMAIL)];
  const keep = Object.fromEntries(keys.map((k) => [k, process.env[k]]));
  const set = (o: Record<string, string | undefined>) => {
    for (const [k, v] of Object.entries(o)) {
      if (v === undefined) delete process.env[k];
      else Object.assign(process.env, { [k]: v });
    }
  };
  set({ NODE_ENV: "production", KEY_MOCK: undefined, KEY_EMAIL: undefined, MOCK: undefined, KEY_APPLY_ALERT_EMAIL: undefined, GMAIL_CLIENT_ID: undefined, GMAIL_CLIENT_SECRET: undefined, GMAIL_REFRESH_TOKEN: undefined, ...vars });
  try {
    fn();
  } finally {
    set(keep);
  }
}

test("gate with the real env: same switches as every Key email (KEY_EMAIL=off, MOCK=1, tests, no Gmail); KEY_MOCK=1 does not stop it", () => {
  withEnv({ ...GMAIL }, () => assert.deepEqual(applyAlertGateNow(), { ok: true, to: ["david@un8brands.com"] }));
  // The live site runs with KEY_MOCK=1 and must still get the alert, like the approval email.
  withEnv({ ...GMAIL, KEY_MOCK: "1" }, () => assert.equal(applyAlertGateNow().ok, true));
  withEnv({ ...GMAIL, KEY_APPLY_ALERT_EMAIL: "ops@example.com" }, () => assert.deepEqual(applyAlertGateNow(), { ok: true, to: ["ops@example.com"] }));
  for (const off of ["off", "OFF", " off "]) withEnv({ ...GMAIL, KEY_EMAIL: off }, () => assert.equal(applyAlertGateNow().ok, false, off));
  withEnv({ ...GMAIL, MOCK: "1" }, () => assert.equal(applyAlertGateNow().ok, false));
  withEnv({ ...GMAIL, NODE_ENV: "test" }, () => assert.equal(applyAlertGateNow().ok, false));
  withEnv({}, () => assert.equal(applyAlertGateNow().ok, false));
  withEnv({ ...GMAIL, GMAIL_REFRESH_TOKEN: undefined }, () => assert.equal(applyAlertGateNow().ok, false));
});

/* ------------------------------------------------------------------ send */

function fake(opts: { gate?: ApplyAlertDeps["gate"]; send?: ApplyAlertDeps["send"]; log?: ApplyAlertDeps["log"] } = {}) {
  const sent: KeyEmailMessage[] = [];
  const logs: string[] = [];
  let gates = 0;
  const deps: ApplyAlertDeps = {
    gate: () => {
      gates += 1;
      return opts.gate ? opts.gate() : { ok: true, to: ["david@un8brands.com"] };
    },
    send: async (m) => {
      sent.push(m);
      return opts.send ? opts.send(m) : { sent: true, ref: "msg-1" };
    },
    log: (l) => (opts.log ? opts.log(l) : logs.push(l)),
  };
  return { deps, sent, logs, gates: () => gates };
}
const { trial: _trial, ...input } = base;

test("send flow: a new application sends one email to David; trial or not comes from the outcome", async () => {
  const before = { ...applyAlertCounts };
  const f = fake();
  assert.equal(await runApplyAlert("added", input, f.deps), "sent");
  assert.equal(f.sent.length, 1);
  assert.equal(f.sent[0].to, "david@un8brands.com");
  assert.equal(f.sent[0].subject, "New Creator Army application: @jules");
  assert.match(f.sent[0].text, /^Trial: No\./m);
  assert.equal(await runApplyAlert("trial", input, f.deps), "sent");
  assert.match(f.sent[1].text, /^Trial: Yes\./m);
  assert.equal(applyAlertCounts.sent, before.sent + 2);
});

test("send flow: repeat applications send nothing and do not even check the gate", async () => {
  const f = fake();
  for (const kind of ["updated", "already", "joined", "approved"]) assert.equal(await runApplyAlert(kind, input, f.deps), "not_new", kind);
  assert.equal(f.sent.length, 0);
  assert.equal(f.gates(), 0);
  assert.equal(f.logs.length, 0);
});

test("send flow: email off → nothing sent, counted as skipped", async () => {
  const before = { ...applyAlertCounts };
  const f = fake({ gate: () => ({ ok: false, reason: "Email is off while tests run." }) });
  assert.equal(await runApplyAlert("added", input, f.deps), "skipped");
  assert.equal(f.sent.length, 0);
  assert.equal(applyAlertCounts.skipped, before.skipped + 1);
  assert.equal(applyAlertCounts.failed, before.failed);
});

test("send flow: never throws; a refusal, a throwing mailer, a throwing gate and a throwing logger are all swallowed and counted", async () => {
  const before = { ...applyAlertCounts };
  assert.equal(await runApplyAlert("added", input, fake({ send: async () => ({ sent: false, reason: "Gmail is busy right now." }) }).deps), "failed");
  assert.equal(await runApplyAlert("added", input, fake({ send: async () => Promise.reject(new Error("boom jules@example.com")) }).deps), "failed");
  assert.equal(
    await runApplyAlert("trial", input, fake({ gate: () => { throw new Error("env exploded"); } }).deps),
    "failed",
  );
  assert.equal(await runApplyAlert("added", input, fake({ log: () => { throw new Error("log down"); } }).deps), "sent");
  assert.equal(applyAlertCounts.failed, before.failed + 3);
  assert.equal(applyAlertCounts.sent, before.sent + 1);
});

test("send flow: the log line has counts and yes/no only, never the address, name, handle, links or the message", async () => {
  const f = fake();
  await runApplyAlert("added", input, f.deps);
  const g = fake({ send: async () => Promise.reject(new Error("jules@example.com refused")) });
  await runApplyAlert("trial", input, g.deps);
  const h = fake({ gate: () => ({ ok: false, reason: "KEY_APPLY_ALERT_EMAIL is not a valid email address" }) });
  await runApplyAlert("added", input, h.deps);
  const lines = [...f.logs, ...g.logs, ...h.logs];
  assert.equal(lines.length, 3);
  for (const l of lines) {
    for (const secret of ["jules", "Jules", "example.com", "un8brands", "tiktok", "@", "http", "Rivera", "Creator Army"]) assert.equal(l.includes(secret), false, `${secret} in: ${l}`);
    assert.match(l, /^\[key\] apply alert (sent|failed|skipped): trial=(true|false) proofs=\d recipients=\d+ \(since start: sent=\d+ failed=\d+ skipped=\d+\)$/);
  }
  assert.match(f.logs[0], /apply alert sent: trial=false proofs=2 recipients=1/);
  assert.match(g.logs[0], /apply alert failed: trial=true/);
  assert.match(h.logs[0], /apply alert skipped: trial=false proofs=2 recipients=0/);
});
