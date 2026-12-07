import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  APPROVAL_EMAIL_SUBJECT,
  adapterStatus,
  buildApprovalEmail,
  emailFailureReason,
  keyEmail,
  keyEmailLive,
  keyEmailOffReason,
  mockKeyEmail,
  mockKeyEmailOutbox,
  realKeyEmail,
  type KeyEmailAdapter,
  type KeyEmailMessage,
} from "../src/lib/key/adapters";
import {
  applicationPrefill,
  approveWaitlistEntry,
  emailOutcome,
  isUuid,
  onboardingHandleFields,
  resolveAppOrigin,
  type ApprovalInvite,
  type ApprovalStore,
  type WaitlistEntry,
} from "../src/lib/key/approval";
import { buildMime } from "../src/lib/gmail";
import { KEY_CONFIG } from "../src/lib/key/config";

const ORIGIN = "https://lbh-cliff-notes.vercel.app";
const TOKEN = "Zq3vN8sT1kLm0pXyAbCdEfGhIjKlMnOp";
const LINK = `${ORIGIN}/key/i/${TOKEN}`;
const count = (hay: string, needle: string) => hay.split(needle).length - 1;
/** What a reader actually sees: no tags, no attributes. */
const visible = (html: string) => html.replace(/<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]*>/g, " ").replace(/&nbsp;|&middot;/g, " ").replace(/&rsquo;/g, "'").replace(/\s+/g, " ");

/* ------------------------------------------------------- the email itself */

test("approval email: the link appears once in the text and once in the HTML, with the expiry, and no numbers that promise anything", () => {
  const expiresAt = new Date("2026-12-13T20:43:00Z"); // 12:43 pm Pacific, Sunday Dec 13
  const m = buildApprovalEmail({ link: LINK, expiresAt, handle: "jules.marin" });

  assert.equal(m.subject, APPROVAL_EMAIL_SUBJECT);
  assert.equal(m.subject, "You're approved. Your Key is inside.");
  assert.equal(count(m.subject, "http"), 0);

  assert.equal(count(m.text, LINK), 1, "text has the link exactly once");
  assert.equal(count(m.text, "/key/i/"), 1);
  assert.equal(count(m.html, LINK), 1, "HTML has the link exactly once (the button)");
  assert.equal(count(m.html, "/key/i/"), 1);
  assert.match(m.html, new RegExp(`<a href="${LINK.replace(/[.]/g, "\\.")}"[^>]*>Open your Key</a>`));

  for (const body of [m.text, visible(m.html)]) {
    assert.match(body, /You're approved\./i);
    assert.match(body, /works once/);
    assert.match(body, new RegExp(`expires in ${KEY_CONFIG.invites.expiryDays} days, on Sunday, December 13\\.`));
    assert.match(body, /@jules\.marin/);
    assert.match(body, /Creator Army/);
    assert.match(body, /Grow it together\.\s*Split it together\./);
    assert.match(body, /Laurel Bath House/i);
    assert.match(body, /The Key/i);
    // Copy rules: no percentages, no dollar figures, no hype, no promises about money or a sale.
    assert.equal(body.includes("%"), false, "no percent sign");
    assert.equal(body.includes("$"), false, "no dollar sign");
    assert.equal(body.includes("!"), false, "no exclamation marks");
    assert.doesNotMatch(body, /\b(earn|earnings|paid|pay|commission|bonus|money|cash|sold|acqui|big win|income|profit)\b/i);
  }
  for (const s of [m.subject]) assert.equal(/[%$!]/.test(s), false);
});

test("approval email: the expiry date follows the link's own expiry, in Pacific time, and the handle is optional and cleaned", () => {
  // 02:00 UTC on the 14th is still the evening of Sunday the 13th in Los Angeles.
  const late = buildApprovalEmail({ link: LINK, expiresAt: new Date("2026-12-14T02:00:00Z") });
  assert.match(late.text, /on Sunday, December 13\./);
  assert.match(late.text, /We looked at your audience by hand/);
  assert.doesNotMatch(late.text, /@/);

  const one = buildApprovalEmail({ link: LINK, expiresAt: new Date("2026-12-08T20:00:00Z"), expiryDays: 1 });
  assert.match(one.text, /expires in 1 day, on Tuesday, December 8\./);

  const nasty = buildApprovalEmail({ link: LINK, expiresAt: new Date("2026-12-13T20:43:00Z"), handle: '@<script>alert("x")</script>' });
  assert.equal(nasty.html.includes("<script"), false);
  assert.match(nasty.text, /@scriptalertxscript/);
});

test("mailer: an HTML email goes out as plain text + HTML, and the old text-only message is unchanged", () => {
  const m = buildApprovalEmail({ link: LINK, expiresAt: new Date("2026-12-13T20:43:00Z"), handle: "jules" });
  const mime = buildMime({ to: "jules@example.com", subject: m.subject, body: m.text, html: m.html, fromName: "Laurel Bath House" }, "davidt@laurelbathhouse.com", "BOUND");
  const [head, ...rest] = mime.split("\r\n\r\n");
  assert.match(head, /^From: "Laurel Bath House" <davidt@laurelbathhouse\.com>$/m);
  assert.match(head, /^To: jules@example\.com$/m);
  assert.match(head, /^Subject: You're approved\. Your Key is inside\.$/m);
  assert.match(head, /^Content-Type: multipart\/alternative; boundary="BOUND"$/m);
  const parts = rest.join("\r\n\r\n").split("--BOUND").filter((p) => p.trim() && p.trim() !== "--");
  assert.equal(parts.length, 2);
  const decode = (p: string) => Buffer.from(p.split("\r\n\r\n")[1].replace(/\s+/g, ""), "base64").toString("utf8");
  assert.match(parts[0], /Content-Type: text\/plain; charset="UTF-8"/);
  assert.match(parts[1], /Content-Type: text\/html; charset="UTF-8"/);
  assert.equal(decode(parts[0]), m.text);
  assert.equal(decode(parts[1]), m.html);
  assert.ok(mime.split("\r\n").every((line) => line.length <= 200), "no over-long lines");
  assert.match(mime, /--BOUND--\r\n$/);

  // No sender configured: no fake From line; Gmail fills in the connected mailbox.
  assert.doesNotMatch(buildMime({ to: "a@b.co", subject: "s", body: "t", html: "<p>t</p>" }, "me", "B"), /^From:/m);
  // A header can never be split by a stray line break.
  assert.doesNotMatch(buildMime({ to: "a@b.co\r\nBcc: x@y.z", subject: "s", body: "t", html: "<p>t</p>" }, "a@b.co", "B").split("\r\n\r\n")[0], /^Bcc:/m);

  // The CRM's text-only email is byte-for-byte what it was.
  assert.equal(
    buildMime({ to: "c@d.co", subject: "Hello", body: "Hi there", inReplyTo: "<id@mail>" }, "outreach@laurelbathhouse.com"),
    ['From: outreach@laurelbathhouse.com', "To: c@d.co", "Subject: Hello", "In-Reply-To: <id@mail>", "References: <id@mail>", "MIME-Version: 1.0", 'Content-Type: text/plain; charset="UTF-8"'].join("\r\n") + "\r\n\r\nHi there",
  );
});

/* ------------------------------------------------------------- the switch */

const GMAIL = { GMAIL_CLIENT_ID: "id", GMAIL_CLIENT_SECRET: "secret", GMAIL_REFRESH_TOKEN: "refresh" };
function withEnv(vars: Record<string, string | undefined>, fn: () => void | Promise<void>) {
  const keys = ["NODE_ENV", "KEY_MOCK", "KEY_EMAIL", "MOCK", ...Object.keys(GMAIL)];
  const keep = Object.fromEntries(keys.map((k) => [k, process.env[k]]));
  const set = (o: Record<string, string | undefined>) => {
    for (const [k, v] of Object.entries(o)) {
      if (v === undefined) delete process.env[k];
      else Object.assign(process.env, { [k]: v });
    }
  };
  set({ NODE_ENV: "production", KEY_MOCK: undefined, KEY_EMAIL: undefined, MOCK: undefined, GMAIL_CLIENT_ID: undefined, GMAIL_CLIENT_SECRET: undefined, GMAIL_REFRESH_TOKEN: undefined, ...vars });
  const done = () => set(keep);
  try {
    const r = fn();
    if (r instanceof Promise) return r.finally(done);
    done();
  } catch (e) {
    done();
    throw e;
  }
}

test("email adapter: live when Gmail is set; KEY_MOCK=1 does NOT turn it off; KEY_EMAIL=off and MOCK=1 do", () => {
  withEnv({}, () => {
    assert.equal(keyEmailLive(), false);
    assert.equal(keyEmailOffReason(), "Gmail isn't connected on this site.");
    assert.equal(keyEmail(), mockKeyEmail);
    assert.equal(adapterStatus().email, false);
  });
  withEnv({ ...GMAIL }, () => {
    assert.equal(keyEmailLive(), true);
    assert.equal(keyEmailOffReason(), null);
    assert.equal(keyEmail(), realKeyEmail);
    assert.equal(adapterStatus().email, true);
  });
  // The live site today: every other Key adapter is held back, the approval email still sends.
  withEnv({ ...GMAIL, KEY_MOCK: "1" }, () => {
    assert.equal(keyEmailLive(), true);
    assert.equal(keyEmail(), realKeyEmail);
    const s = adapterStatus();
    assert.equal(s.mock, true);
    assert.equal(s.email, true);
    assert.deepEqual([s.storage, s.shopify, s.payouts, s.ocr], [false, false, false, false]);
  });
  for (const off of ["off", "OFF", " off "]) {
    withEnv({ ...GMAIL, KEY_EMAIL: off }, () => {
      assert.equal(keyEmailLive(), false);
      assert.match(keyEmailOffReason() ?? "", /switched off/);
      assert.equal(keyEmail(), mockKeyEmail);
      assert.equal(adapterStatus().email, false);
    });
  }
  withEnv({ ...GMAIL, MOCK: "1" }, () => {
    assert.equal(keyEmailLive(), false);
    assert.match(keyEmailOffReason() ?? "", /demo mode/);
  });
  withEnv({ ...GMAIL, GMAIL_REFRESH_TOKEN: undefined }, () => assert.equal(keyEmailLive(), false));
  withEnv({ ...GMAIL, GMAIL_CLIENT_SECRET: "  " }, () => assert.equal(keyEmailLive(), false));
  withEnv({ ...GMAIL, NODE_ENV: "test" }, () => assert.equal(keyEmailLive(), false));
  withEnv({ ...GMAIL, KEY_EMAIL: "on" }, () => assert.equal(keyEmailLive(), true));
});

test("email adapter: the mock never touches the network and never claims it sent", async () => {
  const realFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = (async () => {
    calls++;
    throw new Error("network is not allowed in tests");
  }) as typeof fetch;
  try {
    await withEnv({ KEY_EMAIL: "off", ...GMAIL }, async () => {
      const before = mockKeyEmailOutbox.length;
      const m = buildApprovalEmail({ link: LINK, expiresAt: new Date("2026-12-13T20:43:00Z") });
      const res = await keyEmail().send({ to: "jules@example.com", ...m });
      assert.deepEqual(res, { sent: false, reason: "Email is switched off on this site (KEY_EMAIL=off)." });
      assert.equal(mockKeyEmailOutbox.length, before + 1);
      // The mock keeps who + subject only: never the link or the body.
      assert.deepEqual(mockKeyEmailOutbox.at(-1), { to: "jules@example.com", subject: m.subject });
      assert.equal(JSON.stringify(mockKeyEmailOutbox).includes(TOKEN), false);
    });
    assert.equal(calls, 0);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("email failures read as one plain sentence and never carry the link", () => {
  const err = (o: Record<string, unknown>) => Object.assign(new Error(String(o.message ?? "x")), o);
  assert.match(emailFailureReason(err({ name: "GmailError", status: 400, body: `{"error":"invalid_grant"} ${LINK}` })), /connection has expired/);
  assert.match(emailFailureReason(err({ name: "GmailError", status: 401 })), /connection has expired/);
  assert.match(emailFailureReason(err({ name: "GmailError", status: 403 })), /refused/);
  assert.match(emailFailureReason(err({ name: "GmailError", status: 429 })), /busy/);
  assert.match(emailFailureReason(err({ name: "GmailError", status: 400 })), /didn't accept that email address/);
  assert.match(emailFailureReason(err({ name: "GmailError", status: 503 })), /problem on its side/);
  assert.match(emailFailureReason(err({ name: "GmailNotConfiguredError" })), /isn't connected/);
  assert.match(emailFailureReason(err({ name: "KeyEmailTimeout" })), /didn't answer in time/);
  assert.equal(emailFailureReason(new TypeError("fetch failed")), "We couldn't reach Gmail.");
  assert.equal(emailFailureReason(null), "We couldn't reach Gmail.");
  for (const e of [err({ status: 400, body: LINK }), err({ status: 500, message: LINK }), err({ message: LINK })]) assert.equal(emailFailureReason(e).includes(TOKEN), false);
});

/* --------------------------------------------------- approving, end to end */

const W1 = "11111111-1111-4111-8111-111111111111";
const tick = () => new Promise<void>((r) => setImmediate(r));

/** In-memory stand-in for the database, with the same one-statement guards as the real store. */
function memoryStore(entries: WaitlistEntry[]) {
  const waitlist = new Map(entries.map((e) => [e.id, { ...e }]));
  const invites = new Map<string, ApprovalInvite>();
  let n = 0;
  const store: ApprovalStore = {
    async getWaitlist(id) {
      await tick();
      const w = waitlist.get(id);
      return w ? { ...w } : null;
    },
    async getInvite(id) {
      await tick();
      const i = invites.get(id);
      return i ? { ...i } : null;
    },
    async createInvite(entry) {
      await tick();
      n++;
      const id = `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
      const invite: ApprovalInvite = { id, token: `Token${String(n).padStart(4, "0")}xxxxxxxxxxxxxxxxxxxxxxx`, status: "open", expiresAt: new Date("2026-12-13T20:43:00Z"), usedAt: null, inviterId: null, waitlistId: entry.id, emailStatus: null, emailError: null, emailedAt: null };
      invites.set(id, invite);
      return { ...invite };
    },
    async swapInvite(waitlistId, expected, next) {
      await tick();
      const w = waitlist.get(waitlistId);
      if (!w || (w.inviteId ?? null) !== (expected ?? null)) return false;
      w.inviteId = next;
      w.status = "invited";
      return true;
    },
    async retireInvite(id) {
      await tick();
      const i = invites.get(id);
      if (i && i.status === "open" && i.emailStatus === null) i.status = "revoked";
    },
    async claimEmail(id) {
      await tick();
      const i = invites.get(id);
      if (!i || i.emailStatus !== null) return false;
      i.emailStatus = "sending";
      return true;
    },
    async recordEmail(id, r) {
      await tick();
      const i = invites.get(id);
      if (i) Object.assign(i, { emailStatus: r.status, emailError: r.error, emailedAt: r.status === "sent" ? r.at : null });
    },
  };
  return { store, waitlist, invites };
}

function fakeMailer(behave: (msg: KeyEmailMessage) => Promise<{ sent: true; ref: string | null } | { sent: false; reason: string }> = async () => ({ sent: true, ref: "gmail-1" })) {
  const sent: KeyEmailMessage[] = [];
  const mailer: KeyEmailAdapter = {
    live: true,
    async send(msg) {
      sent.push(msg);
      await tick();
      return behave(msg);
    },
  };
  return { mailer, sent };
}

const applicant = (over: Partial<WaitlistEntry> = {}): WaitlistEntry => ({ id: W1, email: "jules@example.com", tiktokHandle: "jules.marin", igHandle: null, status: "new", inviteId: null, ...over });
const noSleep = async () => {};

test("approve: makes the link, ties it to the application, and emails it once", async () => {
  const db = memoryStore([applicant()]);
  const { mailer, sent } = fakeMailer();
  const res = await approveWaitlistEntry({ waitlistId: W1, expectedInviteId: null, origin: `${ORIGIN}/` }, { store: db.store, mailer, now: () => new Date("2026-12-06T20:43:00Z") });
  assert.equal(res.ok, true);
  if (!res.ok) return;
  assert.deepEqual({ created: res.created, email: res.email, emailError: res.emailError }, { created: true, email: "sent", emailError: null });

  const w = db.waitlist.get(W1)!;
  const invite = db.invites.get(res.inviteId)!;
  assert.equal(w.status, "invited");
  assert.equal(w.inviteId, invite.id);
  assert.equal(invite.waitlistId, W1, "the invite knows which application it came from");
  assert.equal(invite.status, "open");
  assert.equal(invite.emailStatus, "sent");
  assert.equal(invite.emailedAt?.toISOString(), "2026-12-06T20:43:00.000Z");

  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, "jules@example.com");
  assert.equal(sent[0].subject, APPROVAL_EMAIL_SUBJECT);
  const link = `${ORIGIN}/key/i/${invite.token}`;
  assert.equal(count(sent[0].text, link), 1);
  assert.equal(count(sent[0].html, link), 1);
  assert.match(sent[0].text, /@jules\.marin/);

  assert.deepEqual(emailOutcome(invite, w.email), { tone: "ok", headline: "Emailed to jules@example.com", detail: null });
});

test("approve: a failed email never loses the approval or the link", async () => {
  const cases: Array<[string, Parameters<typeof fakeMailer>[0], RegExp]> = [
    ["mailer says no", async () => ({ sent: false, reason: "The Gmail connection has expired. Reconnect Gmail, then tap Resend." }), /connection has expired/],
    ["mailer throws", async () => { throw new Error("boom"); }, /unexpected error/],
  ];
  for (const [name, behave, why] of cases) {
    const db = memoryStore([applicant()]);
    const { mailer, sent } = fakeMailer(behave);
    const res = await approveWaitlistEntry({ waitlistId: W1, expectedInviteId: null, origin: ORIGIN }, { store: db.store, mailer });
    assert.equal(res.ok, true, name);
    if (!res.ok) continue;
    assert.equal(res.email, "failed", name);
    assert.match(res.emailError ?? "", why, name);
    const w = db.waitlist.get(W1)!;
    const invite = db.invites.get(res.inviteId)!;
    assert.equal(w.status, "invited", `${name}: still approved`);
    assert.equal(w.inviteId, invite.id, `${name}: still points at the link`);
    assert.equal(invite.status, "open", `${name}: the link still works`);
    assert.match(invite.token, /^Token0001/);
    assert.equal(invite.emailStatus, "failed");
    assert.equal(invite.emailedAt, null);
    assert.equal(sent.length, 1);
    const out = emailOutcome(invite, w.email);
    assert.equal(out.tone, "warn");
    assert.equal(out.headline, "Couldn't email — copy the link and send it yourself");
    assert.match(out.detail ?? "", why);
  }

  // Even if writing down the email result fails, the approval and the link stand.
  const db = memoryStore([applicant()]);
  db.store.recordEmail = async () => {
    throw new Error("db hiccup");
  };
  const res = await approveWaitlistEntry({ waitlistId: W1, expectedInviteId: null, origin: ORIGIN }, { store: db.store, mailer: fakeMailer().mailer });
  assert.equal(res.ok, true);
  assert.equal(db.waitlist.get(W1)!.status, "invited");
  assert.equal(db.invites.size, 1);
  assert.match(emailOutcome([...db.invites.values()][0], "jules@example.com").headline, /Couldn't confirm the email — copy the link/);

  // The mock adapter (email off) is the same story: approved, link kept, told to send it by hand.
  const off = memoryStore([applicant()]);
  const r2 = await approveWaitlistEntry({ waitlistId: W1, expectedInviteId: null, origin: ORIGIN }, { store: off.store, mailer: mockKeyEmail });
  assert.equal(r2.ok && r2.email, "failed");
  assert.equal(off.waitlist.get(W1)!.status, "invited");
  assert.equal([...off.invites.values()][0].status, "open");
});

test("approve: a double tap makes one link and sends one email", async () => {
  // Two taps landing at the same moment (both forms carry "no link yet").
  const a = memoryStore([applicant()]);
  const ma = fakeMailer();
  const both = await Promise.all([
    approveWaitlistEntry({ waitlistId: W1, expectedInviteId: null, origin: ORIGIN }, { store: a.store, mailer: ma.mailer, sleep: noSleep }),
    approveWaitlistEntry({ waitlistId: W1, expectedInviteId: null, origin: ORIGIN }, { store: a.store, mailer: ma.mailer, sleep: noSleep }),
  ]);
  assert.equal(ma.sent.length, 1, "one email");
  assert.deepEqual(both.map((r) => r.ok && r.created).sort(), [false, true]);
  const live = [...a.invites.values()].filter((i) => i.status === "open");
  assert.equal(live.length, 1, "one working link");
  assert.equal(a.waitlist.get(W1)!.inviteId, live[0].id);
  assert.ok(both.every((r) => r.ok && r.inviteId === live[0].id), "both taps land on the same link");
  assert.ok([...a.invites.values()].filter((i) => i.status !== "open").every((i) => i.status === "revoked" && i.emailStatus === null), "the spare was retired, never emailed");

  // Two taps one after the other (the second still carries the stale form).
  const b = memoryStore([applicant()]);
  const mb = fakeMailer();
  const first = await approveWaitlistEntry({ waitlistId: W1, expectedInviteId: null, origin: ORIGIN }, { store: b.store, mailer: mb.mailer });
  const second = await approveWaitlistEntry({ waitlistId: W1, expectedInviteId: null, origin: ORIGIN }, { store: b.store, mailer: mb.mailer });
  assert.equal(mb.sent.length, 1);
  assert.equal(b.invites.size, 1);
  assert.equal(first.ok && first.created, true);
  assert.deepEqual(second, { ok: true, inviteId: first.ok ? first.inviteId : "", created: false, email: "unchanged", emailError: null });

  // Ten taps: still one.
  const c = memoryStore([applicant()]);
  const mc = fakeMailer();
  await Promise.all(Array.from({ length: 10 }, () => approveWaitlistEntry({ waitlistId: W1, expectedInviteId: null, origin: ORIGIN }, { store: c.store, mailer: mc.mailer, sleep: noSleep })));
  assert.equal(mc.sent.length, 1);
  assert.equal([...c.invites.values()].filter((i) => i.status === "open").length, 1);
});

test("resend: a fresh link and one new email; a double tap on Resend still sends one; a joined person gets nothing", async () => {
  const db = memoryStore([applicant()]);
  const { mailer, sent } = fakeMailer();
  const first = await approveWaitlistEntry({ waitlistId: W1, expectedInviteId: null, origin: ORIGIN }, { store: db.store, mailer });
  assert.ok(first.ok);
  if (!first.ok) return;

  const again = await Promise.all([
    approveWaitlistEntry({ waitlistId: W1, expectedInviteId: first.inviteId, origin: ORIGIN }, { store: db.store, mailer, sleep: noSleep }),
    approveWaitlistEntry({ waitlistId: W1, expectedInviteId: first.inviteId, origin: ORIGIN }, { store: db.store, mailer, sleep: noSleep }),
  ]);
  assert.equal(sent.length, 2, "one email for the first link, one for the resend");
  const second = again.find((r) => r.ok && r.created);
  assert.ok(second?.ok);
  if (!second?.ok) return;
  assert.notEqual(second.inviteId, first.inviteId);
  assert.equal(db.waitlist.get(W1)!.inviteId, second.inviteId);
  const tokens = sent.map((m) => /\/key\/i\/([A-Za-z0-9_-]+)/.exec(m.text)?.[1]);
  assert.equal(new Set(tokens).size, 2, "each link is emailed at most once");
  // The first link still works until it is used or expires (they may find that email first).
  assert.equal(db.invites.get(first.inviteId)!.status, "open");

  // They joined with the newest link: Resend does nothing.
  Object.assign(db.invites.get(second.inviteId)!, { status: "used", usedAt: new Date() });
  const after = await approveWaitlistEntry({ waitlistId: W1, expectedInviteId: second.inviteId, origin: ORIGIN }, { store: db.store, mailer });
  assert.deepEqual(after, { ok: true, inviteId: second.inviteId, created: false, email: "unchanged", emailError: null });
  assert.equal(sent.length, 2);
});

test("approve: unknown or malformed ids do nothing, and nothing is ever logged with the token or the message", async () => {
  const db = memoryStore([applicant()]);
  const { mailer, sent } = fakeMailer(async () => ({ sent: false, reason: "We couldn't reach Gmail." }));
  const logged: string[] = [];
  const keep = { log: console.log, info: console.info, warn: console.warn, error: console.error, debug: console.debug };
  for (const k of Object.keys(keep) as Array<keyof typeof keep>) console[k] = (...a: unknown[]) => void logged.push(a.map(String).join(" "));
  try {
    assert.deepEqual(await approveWaitlistEntry({ waitlistId: "22222222-2222-4222-8222-222222222222", origin: ORIGIN }, { store: db.store, mailer }), { ok: false, reason: "not_found" });
    assert.deepEqual(await approveWaitlistEntry({ waitlistId: "'; drop table key_invites; --", origin: ORIGIN }, { store: db.store, mailer }), { ok: false, reason: "not_found" });
    assert.equal(sent.length, 0);
    const ok = await approveWaitlistEntry({ waitlistId: W1, expectedInviteId: "", origin: ORIGIN }, { store: db.store, mailer });
    assert.equal(ok.ok && ok.email, "failed");
    const good = memoryStore([applicant()]);
    await approveWaitlistEntry({ waitlistId: W1, origin: ORIGIN }, { store: good.store, mailer: fakeMailer().mailer });
  } finally {
    Object.assign(console, keep);
  }
  assert.deepEqual(logged, [], "the approval path logs nothing at all");
  assert.equal(isUuid(W1), true);
  assert.equal(isUuid("nope"), false);
  assert.equal(isUuid(null), false);
});

test("waitlist page wording for every email state", () => {
  assert.deepEqual(emailOutcome({ emailStatus: "sent", emailError: null }, "name@example.com"), { tone: "ok", headline: "Emailed to name@example.com", detail: null });
  assert.deepEqual(emailOutcome({ emailStatus: "failed", emailError: "Gmail isn't connected on this site." }, "name@example.com"), {
    tone: "warn",
    headline: "Couldn't email — copy the link and send it yourself",
    detail: "Gmail isn't connected on this site.",
  });
  assert.equal(emailOutcome({ emailStatus: "failed", emailError: null }, "a@b.co").detail, "The email didn't go out.");
  assert.match(emailOutcome({ emailStatus: "sending", emailError: null }, "a@b.co").headline, /copy the link and send it yourself/);
  assert.match(emailOutcome({ emailStatus: null, emailError: null }, "a@b.co").headline, /^Not emailed — copy the link/);
});

/* -------------------------------------- the application carries into onboarding */

test("prefill: a TikTok application fills the TikTok box, an Instagram application fills the Instagram box, a member invite fills nothing", () => {
  const house = { inviterId: null, waitlistId: W1 };

  const tt = applicationPrefill(house, { id: W1, email: "Jules@Example.com", tiktokHandle: "jules.marin", igHandle: null });
  assert.deepEqual(tt, { tiktok: "jules.marin", instagram: null, email: "jules@example.com" });
  assert.deepEqual(onboardingHandleFields(null, tt), {
    tiktok: { value: "@jules.marin", fromApplication: true, optional: false },
    instagram: { value: "", fromApplication: false, optional: true },
  });

  const ig = applicationPrefill(house, { id: W1, email: "noa@example.com", tiktokHandle: null, igHandle: "noa.reyes" });
  assert.deepEqual(ig, { tiktok: null, instagram: "noa.reyes", email: "noa@example.com" });
  assert.deepEqual(onboardingHandleFields(null, ig), {
    tiktok: { value: "", fromApplication: false, optional: true },
    instagram: { value: "@noa.reyes", fromApplication: true, optional: false },
  });

  // A member's own "Share Key" link: nothing carries over, both boxes as they are today.
  const empty = { tiktok: { value: "", fromApplication: false, optional: false }, instagram: { value: "", fromApplication: false, optional: false } };
  assert.equal(applicationPrefill({ inviterId: "33333333-3333-4333-8333-333333333333", waitlistId: null }, null), null);
  assert.equal(applicationPrefill({ inviterId: "33333333-3333-4333-8333-333333333333", waitlistId: W1 }, { id: W1, email: "x@y.co", tiktokHandle: "x", igHandle: null }), null, "a member invite never carries an application");
  assert.deepEqual(onboardingHandleFields(null, null), empty);

  // A house invite with no application behind it, or one that points at a different application: nothing.
  assert.equal(applicationPrefill({ inviterId: null, waitlistId: null }, { id: W1, email: "x@y.co", tiktokHandle: "x", igHandle: null }), null);
  assert.equal(applicationPrefill({ inviterId: null, waitlistId: "44444444-4444-4444-8444-444444444444" }, { id: W1, email: "x@y.co", tiktokHandle: "x", igHandle: null }), null);
  assert.equal(applicationPrefill(null, { id: W1, email: "x@y.co", tiktokHandle: "x", igHandle: null }), null);
});

test("prefill: handles the member already saved win, and they can clear the application's handle for good", () => {
  const applied = { tiktok: "jules.marin", instagram: null, email: "jules@example.com" };
  // Step 1 not saved yet (member row exists, no handles): still prefilled.
  assert.equal(onboardingHandleFields({ tiktokHandle: null, igHandle: null }, applied).tiktok.value, "@jules.marin");
  // They changed it: their value shows, no "From your application".
  assert.deepEqual(onboardingHandleFields({ tiktokHandle: "julesnew", igHandle: "jules.ig" }, applied), {
    tiktok: { value: "@julesnew", fromApplication: false, optional: false },
    instagram: { value: "@jules.ig", fromApplication: false, optional: false },
  });
  // They removed TikTok and kept only Instagram: TikTok stays empty when they come back.
  assert.equal(onboardingHandleFields({ tiktokHandle: null, igHandle: "jules.ig" }, applied).tiktok.value, "");
});

/* ------------------------------------------------------- the emailed address */

test("invite links use the real public address of the app", () => {
  const live = { forwardedHost: "lbh-cliff-notes.vercel.app", host: "lbh-cliff-notes.vercel.app", forwardedProto: "https" };
  // Nothing set: the host the admin is on.
  assert.equal(resolveAppOrigin(live), ORIGIN);
  // KEY_APP_URL set properly: it wins (and a trailing slash is dropped).
  assert.equal(resolveAppOrigin({ ...live, fixed: "https://key.laurelbathhouse.com/" }), "https://key.laurelbathhouse.com");
  assert.equal(resolveAppOrigin({ ...live, fixed: `${ORIGIN}/` }), ORIGIN);
  // A leftover localhost value on the live site can't put a dead link in an email.
  assert.equal(resolveAppOrigin({ ...live, fixed: "http://localhost:3000" }), ORIGIN);
  // Junk values fall through to the request host.
  for (const junk of ["", "   ", "not a url", "ftp://x.y", "javascript:alert(1)"]) assert.equal(resolveAppOrigin({ ...live, fixed: junk }), ORIGIN);
  // A public host is always https, even if a proxy says otherwise; proxies that send lists are handled.
  assert.equal(resolveAppOrigin({ host: "lbh-cliff-notes.vercel.app", forwardedProto: "http" }), ORIGIN);
  assert.equal(resolveAppOrigin({ forwardedHost: "lbh-cliff-notes.vercel.app, internal:3000", forwardedProto: "https,http" }), ORIGIN);
  // Local development keeps working.
  assert.equal(resolveAppOrigin({ host: "localhost:3000" }), "http://localhost:3000");
  assert.equal(resolveAppOrigin({ host: "localhost:3000", fixed: "http://localhost:3100" }), "http://localhost:3100");
  // Approving from a one-off Vercel deployment address of the live site still emails the real address…
  const prod = { vercelEnv: "production", vercelProductionUrl: "lbh-cliff-notes.vercel.app" };
  assert.equal(resolveAppOrigin({ ...prod, forwardedHost: "lbh-cliff-notes-9x8y7z-team.vercel.app", forwardedProto: "https" }), ORIGIN);
  assert.equal(resolveAppOrigin({ ...prod, ...live }), ORIGIN);
  // …a custom domain the admin is on is kept, and a preview deployment keeps its own address.
  assert.equal(resolveAppOrigin({ ...prod, forwardedHost: "key.laurelbathhouse.com" }), "https://key.laurelbathhouse.com");
  assert.equal(resolveAppOrigin({ vercelEnv: "preview", vercelProductionUrl: "lbh-cliff-notes.vercel.app", forwardedHost: "lbh-cliff-notes-git-x-team.vercel.app" }), "https://lbh-cliff-notes-git-x-team.vercel.app");
  // No request at all: Vercel's own production address, then localhost.
  assert.equal(resolveAppOrigin({ vercelProductionUrl: "lbh-cliff-notes.vercel.app" }), ORIGIN);
  assert.equal(resolveAppOrigin({}), "http://localhost:3000");
  // A hostile Host header can't smuggle anything into the link.
  assert.equal(resolveAppOrigin({ host: "evil.com/x?y=<script>", vercelProductionUrl: "lbh-cliff-notes.vercel.app" }), ORIGIN);
});

/* ------------------------------------------------------------ the migration */

test("migration 0011 only adds to key_invites and is safe to run on a live database, twice", () => {
  const sql = fs.readFileSync(path.join(__dirname, "..", "drizzle", "0011_key_approval_email.sql"), "utf8");
  const statements = sql
    .split("--> statement-breakpoint")
    .map((s) => s.replace(/^\s*--.*$/gm, "").trim())
    .filter(Boolean);
  assert.equal(statements.length, 6);
  for (const s of statements) {
    assert.doesNotMatch(s, /\b(DROP|DELETE|TRUNCATE|RENAME|NOT NULL|ALTER COLUMN)\b/i, s);
    const tables = [...s.matchAll(/"(key_[a-z_]+|[a-z_]+)"\s*(?:AS|ADD|USING|SET|\()/g)].map((m) => m[1]);
    assert.ok(/^(ALTER TABLE "key_invites" ADD COLUMN IF NOT EXISTS|CREATE INDEX IF NOT EXISTS "key_invites_waitlist_idx" ON "key_invites"|UPDATE "key_invites")/.test(s), s);
    assert.ok(tables.every((t) => t.startsWith("key_")), s);
  }
  assert.match(statements[5], /WHERE i\."waitlist_id" IS NULL/);
  const journal = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "drizzle", "meta", "_journal.json"), "utf8")) as { entries: Array<{ idx: number; tag: string; when: number }> };
  const last = journal.entries.at(-1)!;
  assert.equal(last.tag, "0011_key_approval_email");
  assert.ok(last.when > journal.entries.at(-2)!.when, "runs after 0010");
});
