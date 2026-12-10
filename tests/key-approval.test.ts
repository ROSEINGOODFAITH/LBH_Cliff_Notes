import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  APPROVAL_EMAIL_SUBJECT,
  adapterStatus,
  approvalEmailBenefits,
  approvalEmailFigures,
  buildApprovalEmail,
  clerkInvitationRequest,
  clerkInvite,
  clerkInviteAdapterFor,
  clerkInviteFailureReason,
  clerkInviteLive,
  clerkInviteOffReason,
  clerkEmailHasLogin,
  mockClerkInvite,
  realClerkInvite,
  safeClerkInvitationUrl,
  type ClerkInviteAdapter,
  type ClerkInviteClient,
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
  inviteDestination,
  resolveInviteDestination,
  isUuid,
  linkOutcome,
  memberSeedFromApplication,
  onboardingHandleFields,
  onboardingSteps,
  plainLinkNote,
  resolveAppOrigin,
  type ApprovalInvite,
  type ApprovalStore,
  type WaitlistEntry,
} from "../src/lib/key/approval";
import { buildMime } from "../src/lib/gmail";
import { parseHandleInput } from "../src/lib/key/handles";
import { KEY_CONFIG } from "../src/lib/key/config";

const ORIGIN = "https://lbh-cliff-notes.vercel.app";
const TOKEN = "Zq3vN8sT1kLm0pXyAbCdEfGhIjKlMnOp";
/** Bottles that unlock the VIP Ulta box (config; David's number is pinned to 3 below). */
const UNLOCK = KEY_CONFIG.path.vipBoxUnlockBottles;
const LINK = `${ORIGIN}/key/i/${TOKEN}`;
const count = (hay: string, needle: string) => hay.split(needle).length - 1;
/** What a reader actually sees: no tags, no attributes. */
const visible = (html: string) => html.replace(/<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]*>/g, " ").replace(/&nbsp;|&middot;/g, " ").replace(/&rsquo;/g, "'").replace(/\s+/g, " ");

/* ------------------------------------------------------- the email itself */

test("approval email: benefits first, the link once in the text and once in the HTML, the expiry, and only the approved figures", () => {
  const expiresAt = new Date("2026-12-13T20:43:00Z"); // 12:43 pm Pacific, Sunday Dec 13
  const m = buildApprovalEmail({ link: LINK, expiresAt, handle: "jules.marin" });

  assert.equal(m.subject, APPROVAL_EMAIL_SUBJECT);
  assert.equal(m.subject, "You're approved. Here's what your Key opens.");
  assert.equal(count(m.subject, "http"), 0);
  assert.equal(/[%$!]/.test(m.subject), false);

  assert.equal(count(m.text, LINK), 1, "text has the link exactly once");
  assert.equal(count(m.text, "/key/i/"), 1);
  assert.equal(count(m.text, "http"), 2, "the Key link and the terms link, nothing else");
  assert.equal(count(m.html, LINK), 1, "HTML has the link exactly once (the button)");
  assert.equal(count(m.html, "/key/i/"), 1);
  assert.equal(count(m.html, "href="), 2, "the button, and \"Terms apply.\" linking to The details");
  // "Terms apply." links to the public fine-print page on the same address as the Key (it opens signed out).
  assert.equal(KEY_CONFIG.termsPath, "/key/details");
  assert.match(m.html, new RegExp(`<a href="${ORIGIN.replace(/[.]/g, "\\.")}/key/details"[^>]*>Terms apply\\.</a>`));
  assert.match(m.text, new RegExp(`Terms apply\\. ${ORIGIN.replace(/[.]/g, "\\.")}/key/details\\n`));
  // Onboarding is link-first and the scent is optional (Dec 9 2026): the steps line says so, in both versions.
  for (const body of [m.text, visible(m.html)]) {
    assert.match(body, /It takes about a minute: make your login, get your link and code, then pick your scent\./);
    assert.doesNotMatch(body, /your link and your code are waiting/);
  }
  assert.match(m.html, new RegExp(`<a href="${LINK.replace(/[.]/g, "\\.")}"[^>]*>Open your Key</a>`));

  // Every figure comes from config (pathFigures); the two that arrive with the Ulta work fall back to David's approved terms.
  assert.deepEqual(approvalEmailFigures(), { linkRate: "15%", ultaRate: "25%", videoBonus: "$200", topN: KEY_CONFIG.quarterlyBonus.topN, potRate: "5%", unlockBottles: KEY_CONFIG.path.vipBoxUnlockBottles });
  assert.equal(KEY_CONFIG.quarterlyBonus.topN, 5, "David's decision (Dec 2026): the top 5 split the pot");
  assert.equal(KEY_CONFIG.path.vipBoxUnlockBottles, 3, "David's decision (Dec 9 2026): 3 bottles unlock the VIP Ulta box (was 5)");
  assert.equal(approvalEmailBenefits().length, 6);

  for (const body of [m.text, visible(m.html)]) {
    assert.match(body, /You're approved\./i);
    assert.match(body, /What your Key opens/i);
    // What the Key opens, in order, right after "You're approved" and before the button: the money, the three stops of the path, the pot, The Big Win.
    const lines = [
      "Get paid on every bottle you sell: 15% through your link, 25% on Ulta receipts.",
      "Pick your scent, on the House: we send a 50ml bottle.",
      `Sell ${UNLOCK} bottles: your VIP Ulta box unlocks.`,
      "$200 per approved video filmed inside a Laurel Bath House Ulta store. Only approved videos are paid.",
      `The pot: Laurel Bath House adds 5% of every sale, and every quarter the top ${KEY_CONFIG.quarterlyBonus.topN} sellers split it.`,
      // The Big Win is not live (Dec 8 2026): its line carries the stamp, word for word, between the name and the sentence.
      "The Big Win",
      "IN PROGRESS. NOT AVAILABLE YET",
      "if Laurel Bath House is ever sold, in whole or in part, the army shares in that sale.",
    ];
    let at = body.search(/You're approved\./i);
    for (const line of lines) {
      const i = body.indexOf(line);
      assert.ok(i > at, `"${line}" is there, in order`);
      at = i;
    }
    assert.ok(body.indexOf("Open your Key") > at, "the benefits come before the button");

    // The only figures: 15%, 25%, the pot's 5%, $200, "3 bottles" and "top 5". No other % or $ anywhere, and no gift box wording.
    assert.deepEqual(body.match(/\d+(?:\.\d+)?\s?%/g), ["15%", "25%", "5%"]);
    assert.equal(count(body, "%"), 3);
    // Plus, while it is on, the invite bonus amount in its one highlighted line (David, Dec 8 2026).
    assert.deepEqual(body.match(/\$\s?[\d,]+/g), ["$200", "$50"]);
    assert.equal(count(body, "$"), 2);
    assert.equal(count(body, `${UNLOCK} bottles`), 1);
    assert.equal(count(body, `top ${KEY_CONFIG.quarterlyBonus.topN} sellers`), 1);
    assert.doesNotMatch(body, /gift box|Traveler/i, "the gift box is now the VIP Ulta box, unlocked by selling");
    // The video bonus never appears without the rule that only approved videos are paid.
    assert.match(body, /\$200 per approved video/);
    assert.match(body, /Only approved videos are paid\./);
    // Nothing promised: the sale stays an "if", there is a Terms line, and no outcome words.
    assert.match(body, /if Laurel Bath House is ever sold, in whole or in part,/);
    assert.match(body, /Terms apply\./);
    assert.doesNotMatch(body, /\b(guarantee[ds]?|you will (earn|make)|you'll (earn|make)|will be sold|when .{0,30} is sold|up to|at least|unlimited)\b/i);
    assert.equal(body.includes("!"), false, "no exclamation marks");

    assert.match(body, /works once/);
    assert.match(body, new RegExp(`expires in ${KEY_CONFIG.invites.expiryDays} days, on Sunday, December 13\\.`));
    assert.match(body, /@jules\.marin/);
    assert.match(body, /Creator Army/);
    assert.match(body, /Grow it together\.\s*Split it together\./);
    assert.match(body, /If you didn't ask to join, you can ignore this email\./);
  }
  // Skimmable: the whole text version stays short (the invite bonus line, while the offer is on, adds about 16 words).
  assert.ok(m.text.split(/\s+/).length < 215, `text is ${m.text.split(/\s+/).length} words`);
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
  assert.match(head, /^Subject: You're approved\. Here's what your Key opens\.$/m);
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
    async retireOlderInvites(waitlistId, keep) {
      await tick();
      const out: Array<{ id: string; clerkInvitationId: string | null }> = [];
      for (const i of invites.values()) {
        if (i.waitlistId === waitlistId && i.id !== keep && i.status === "open") {
          i.status = "revoked";
          out.push({ id: i.id, clerkInvitationId: i.clerkInvitationId ?? null });
        }
      }
      return out;
    },
    async setLink(id, link) {
      await tick();
      const i = invites.get(id);
      if (i) Object.assign(i, { linkKind: link.kind, linkNote: link.note, clerkInvitationId: link.clerkInvitationId, clerkInvitationUrl: link.clerkInvitationUrl });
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

test("resend: a fresh link and one new email, the older link retired; a double tap on Resend still sends one; a joined person gets nothing", async () => {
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
  // One working link: the earlier one is retired the moment the new one goes out.
  assert.equal(db.invites.get(first.inviteId)!.status, "revoked");
  assert.equal([...db.invites.values()].filter((i) => i.status === "open").length, 1);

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

/* ----------------------------------------- the no-code link (Clerk invitation) */

function fakeClerk(behave: Partial<{ create: ClerkInviteAdapter["create"]; live: boolean }> = {}) {
  const created: Array<{ email: string; origin: string }> = [];
  const revoked: string[] = [];
  let n = 0;
  const clerk: ClerkInviteAdapter = {
    live: behave.live ?? true,
    async create(args) {
      created.push(args);
      await tick();
      if (behave.create) return behave.create(args);
      n++;
      return { ok: true, id: `inv_${n}`, url: `https://clerk.example.com/v1/tickets/accept?ticket=t${n}` };
    },
    async revoke(id) {
      revoked.push(id);
      await tick();
      return true;
    },
  };
  return { clerk, created, revoked };
}

test("no-code link: an emailed approval gets a Clerk invitation for the same email, and the email still carries our own link", async () => {
  const db = memoryStore([applicant()]);
  const { mailer, sent } = fakeMailer();
  const { clerk, created, revoked } = fakeClerk();
  const res = await approveWaitlistEntry({ waitlistId: W1, expectedInviteId: null, origin: ORIGIN }, { store: db.store, mailer, clerk });
  assert.ok(res.ok && res.email === "sent");
  if (!res.ok) return;
  const invite = db.invites.get(res.inviteId)! as ApprovalInvite & { clerkInvitationUrl?: string | null };
  assert.deepEqual(created, [{ email: "jules@example.com", origin: ORIGIN }], "tied to the email the application used");
  assert.equal(invite.linkKind, "ticket");
  assert.equal(invite.clerkInvitationId, "inv_1");
  assert.equal(invite.clerkInvitationUrl, "https://clerk.example.com/v1/tickets/accept?ticket=t1");
  assert.equal(invite.linkNote ?? null, null);
  assert.deepEqual(revoked, []);
  // The email carries the Key link, never Clerk's URL or its ticket.
  assert.equal(count(sent[0].text, `${ORIGIN}/key/i/${invite.token}`), 1);
  assert.equal(sent[0].text.includes("clerk"), false);
  assert.equal(sent[0].html.includes("ticket"), false);
  assert.equal(linkOutcome(invite), null, "nothing to tell the admin when it just works");
});

test("no-code link degrades safely: Clerk failing, an existing login, or Clerk switched off never lose the approval, the link or the email", async () => {
  const cases: Array<[string, Parameters<typeof fakeClerk>[0], string | null]> = [
    ["Clerk errors", { create: async () => ({ ok: false, reason: "error", message: "Clerk had a problem on its side." }) }, "Couldn't set up the no-code link (Clerk had a problem on its side). They'll be asked for a code when they make their login."],
    ["already has a login", { create: async () => ({ ok: false, reason: "has_login", message: "This email already has a login." }) }, "This email already has a login, so they'll sign in instead of making a new one."],
    ["Clerk throws", { create: async () => { throw new Error("boom"); } }, null],
  ];
  for (const [name, behave, note] of cases) {
    const db = memoryStore([applicant()]);
    const { mailer, sent } = fakeMailer();
    const { clerk } = fakeClerk(behave);
    const res = await approveWaitlistEntry({ waitlistId: W1, expectedInviteId: null, origin: ORIGIN }, { store: db.store, mailer, clerk });
    assert.ok(res.ok, name);
    if (!res.ok) continue;
    const invite = db.invites.get(res.inviteId)!;
    assert.equal(db.waitlist.get(W1)!.status, "invited", `${name}: still approved`);
    assert.equal(invite.status, "open", `${name}: the link still works`);
    if (name === "Clerk throws") {
      // An adapter that breaks its promise never to throw still cannot lose the approval or the link.
      assert.equal(res.email, "failed");
      assert.equal(invite.clerkInvitationId ?? null, null);
      continue;
    }
    assert.equal(res.email, "sent", `${name}: the email still goes out`);
    assert.equal(sent.length, 1);
    assert.equal(invite.linkKind, "plain", `${name}: falls back to the normal sign-up link`);
    assert.equal(invite.clerkInvitationId ?? null, null);
    assert.equal(linkOutcome(invite), note, name);
  }

  // Switched off (mock adapter): plain link, nothing extra said, Clerk never asked.
  const off = memoryStore([applicant()]);
  const offClerk = fakeClerk({ live: false });
  const r = await approveWaitlistEntry({ waitlistId: W1, expectedInviteId: null, origin: ORIGIN }, { store: off.store, mailer: fakeMailer().mailer, clerk: offClerk.clerk });
  assert.ok(r.ok && r.email === "sent");
  assert.deepEqual(offClerk.created, []);
  const offInvite = [...off.invites.values()][0];
  assert.equal(offInvite.linkKind, "plain");
  assert.equal(linkOutcome(offInvite), null);
  assert.equal(plainLinkNote("off", "x"), null);
});

test("no-code link only rides on a link that was actually emailed", async () => {
  // Email is off: the link will be sent by hand, so nothing proves the address. Clerk is never asked.
  const a = memoryStore([applicant()]);
  const ca = fakeClerk();
  const ra = await approveWaitlistEntry({ waitlistId: W1, expectedInviteId: null, origin: ORIGIN }, { store: a.store, mailer: mockKeyEmail, clerk: ca.clerk });
  assert.ok(ra.ok && ra.email === "failed");
  assert.deepEqual(ca.created, []);
  assert.equal([...a.invites.values()][0].linkKind, "plain");

  // The email fails after the invitation was made: the invitation is cancelled and the link goes back to the normal sign-up.
  const b = memoryStore([applicant()]);
  const cb = fakeClerk();
  const rb = await approveWaitlistEntry({ waitlistId: W1, expectedInviteId: null, origin: ORIGIN }, { store: b.store, mailer: fakeMailer(async () => ({ sent: false, reason: "We couldn't reach Gmail." })).mailer, clerk: cb.clerk });
  assert.ok(rb.ok && rb.email === "failed");
  assert.deepEqual(cb.revoked, ["inv_1"]);
  const inv = [...b.invites.values()][0] as ApprovalInvite & { clerkInvitationUrl?: string | null };
  assert.equal(inv.status, "open");
  assert.equal(inv.linkKind, "plain");
  assert.equal(inv.clerkInvitationId, null);
  assert.equal(inv.clerkInvitationUrl, null);
  assert.equal(linkOutcome(inv), "The email didn't go out, so this link uses the normal sign-up. They'll be asked for a code when they make their login.");
});

test("no-code link on Resend: the earlier Clerk invitation is revoked first, so there is one working link and no duplicate", async () => {
  const db = memoryStore([applicant()]);
  const { mailer } = fakeMailer();
  const { clerk, created, revoked } = fakeClerk();
  const first = await approveWaitlistEntry({ waitlistId: W1, expectedInviteId: null, origin: ORIGIN }, { store: db.store, mailer, clerk });
  assert.ok(first.ok);
  if (!first.ok) return;
  const again = await Promise.all([
    approveWaitlistEntry({ waitlistId: W1, expectedInviteId: first.inviteId, origin: ORIGIN }, { store: db.store, mailer, clerk, sleep: noSleep }),
    approveWaitlistEntry({ waitlistId: W1, expectedInviteId: first.inviteId, origin: ORIGIN }, { store: db.store, mailer, clerk, sleep: noSleep }),
  ]);
  const second = again.find((r) => r.ok && r.created);
  assert.ok(second?.ok);
  if (!second?.ok) return;
  assert.deepEqual(revoked, ["inv_1"], "the earlier invitation is cancelled exactly once");
  assert.equal(created.length, 2, "one invitation per emailed link, even on a double tap");
  assert.equal(db.invites.get(first.inviteId)!.status, "revoked");
  assert.equal(db.invites.get(second.inviteId)!.clerkInvitationId, "inv_2");
  assert.equal([...db.invites.values()].filter((i) => i.status === "open" && i.linkKind === "ticket").length, 1);
});

test("Clerk adapter: what we ask Clerk for, and how every answer is handled", async () => {
  assert.deepEqual(clerkInvitationRequest({ email: " Jules@Example.com ", origin: `${ORIGIN}/` }), {
    emailAddress: "jules@example.com",
    redirectUrl: `${ORIGIN}/key/sign-up`,
    notify: false, // Clerk sends nothing; our email carries the link
    ignoreExisting: true, // an older pending invitation is not an error
    expiresInDays: KEY_CONFIG.invites.expiryDays, // same life as the Key link
  });

  const calls: string[] = [];
  const client = (over: Partial<ClerkInviteClient> = {}): ClerkInviteClient => ({
    async hasUserWithEmail() {
      calls.push("lookup");
      return false;
    },
    async createInvitation(req) {
      calls.push(`create:${req.emailAddress}`);
      return { id: "inv_9", url: "https://accounts.example.com/v1/tickets/accept?ticket=abc" };
    },
    async revokeInvitation(id) {
      calls.push(`revoke:${id}`);
    },
    ...over,
  });

  assert.deepEqual(await clerkInviteAdapterFor(client()).create({ email: "jules@example.com", origin: ORIGIN }), { ok: true, id: "inv_9", url: "https://accounts.example.com/v1/tickets/accept?ticket=abc" });
  assert.deepEqual(calls, ["lookup", "create:jules@example.com"]);

  // Already has a login: no invitation is made.
  calls.length = 0;
  assert.deepEqual(await clerkInviteAdapterFor(client({ hasUserWithEmail: async () => true })).create({ email: "jules@example.com", origin: ORIGIN }), { ok: false, reason: "has_login", message: "This email already has a login." });
  assert.deepEqual(calls, []);

  // Clerk answers without a usable link: the half-made invitation is cancelled.
  calls.length = 0;
  for (const url of [undefined, "", "javascript:alert(1)", "http://not-secure.example.com/x"]) {
    const r = await clerkInviteAdapterFor(client({ createInvitation: async () => ({ id: "inv_bad", url }) })).create({ email: "a@b.co", origin: ORIGIN });
    assert.deepEqual(r, { ok: false, reason: "error", message: "Clerk didn't return an invitation link." });
  }
  assert.deepEqual((calls as string[]).filter((c) => c.startsWith("revoke")), ["revoke:inv_bad", "revoke:inv_bad", "revoke:inv_bad", "revoke:inv_bad"]);

  // Clerk throws: one plain sentence, never Clerk's raw reply, never the address.
  const boom = (o: Record<string, unknown>) => async () => {
    throw Object.assign(new Error(String(o.message ?? "x")), o);
  };
  const failing = async (o: Record<string, unknown>) => clerkInviteAdapterFor(client({ createInvitation: boom(o) })).create({ email: "jules@example.com", origin: ORIGIN });
  assert.deepEqual(await failing({ status: 422, errors: [{ code: "form_identifier_exists", message: "That email address is taken. jules@example.com" }] }), { ok: false, reason: "has_login", message: "This email already has a login." });
  assert.deepEqual(await failing({ status: 401 }), { ok: false, reason: "error", message: "Clerk refused the request (check the Clerk key)." });
  assert.deepEqual(await failing({ status: 500, message: "jules@example.com exploded" }), { ok: false, reason: "error", message: "Clerk had a problem on its side." });
  assert.equal(clerkInviteFailureReason(new TypeError("fetch failed")), "We couldn't reach Clerk.");
  assert.equal(clerkInviteFailureReason({ name: "KeyClerkTimeout" }), "Clerk didn't answer in time.");

  // Revoke never throws: an invitation that is already used or gone is simply "nothing to cancel".
  assert.equal(await clerkInviteAdapterFor(client()).revoke("inv_1"), true);
  assert.equal(await clerkInviteAdapterFor(client({ revokeInvitation: boom({ status: 400 }) })).revoke("inv_1"), false);

  assert.equal(safeClerkInvitationUrl("https://accounts.example.com/v1/tickets/accept?ticket=abc"), "https://accounts.example.com/v1/tickets/accept?ticket=abc");
  assert.equal(safeClerkInvitationUrl("http://localhost:3000/x"), "http://localhost:3000/x");
  for (const bad of [null, "", "nope", "ftp://x.y/z", "http://example.com/x", "javascript:alert(1)"]) assert.equal(safeClerkInvitationUrl(bad), null);
});

test("Clerk adapter switch: live with a Clerk key; KEY_MOCK=1 does NOT turn it off; KEY_CLERK_INVITE=off and MOCK=1 do", () => {
  const withClerk = (vars: Record<string, string | undefined>, fn: () => void) => {
    const keep = { CLERK_SECRET_KEY: process.env.CLERK_SECRET_KEY, KEY_CLERK_INVITE: process.env.KEY_CLERK_INVITE };
    delete process.env.CLERK_SECRET_KEY;
    delete process.env.KEY_CLERK_INVITE;
    try {
      withEnv(vars, fn);
    } finally {
      for (const [k, v] of Object.entries(keep)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
      for (const k of Object.keys(vars)) if (!(k in keep) && !["NODE_ENV", "KEY_MOCK", "KEY_EMAIL", "MOCK", ...Object.keys(GMAIL)].includes(k)) delete process.env[k];
    }
  };
  withClerk({}, () => {
    assert.equal(clerkInviteLive(), false);
    assert.equal(clerkInviteOffReason(), "Clerk isn't set up on this site.");
    assert.equal(clerkInvite(), mockClerkInvite);
    assert.equal(adapterStatus().clerkInvite, false);
  });
  withClerk({ CLERK_SECRET_KEY: "sk_test_placeholder" }, () => {
    assert.equal(clerkInviteLive(), true);
    assert.equal(clerkInvite(), realClerkInvite);
    assert.equal(adapterStatus().clerkInvite, true);
  });
  withClerk({ CLERK_SECRET_KEY: "sk_test_placeholder", KEY_MOCK: "1" }, () => {
    assert.equal(clerkInviteLive(), true, "the live site runs with KEY_MOCK=1 and still gets the short path");
    assert.equal(adapterStatus().mock, true);
  });
  withClerk({ CLERK_SECRET_KEY: "sk_test_placeholder", KEY_CLERK_INVITE: "off" }, () => {
    assert.equal(clerkInviteLive(), false);
    assert.match(clerkInviteOffReason() ?? "", /switched off/);
    assert.equal(clerkInvite(), mockClerkInvite);
  });
  withClerk({ CLERK_SECRET_KEY: "sk_test_placeholder", MOCK: "1" }, () => assert.equal(clerkInviteLive(), false));
  withClerk({ CLERK_SECRET_KEY: "sk_test_placeholder", NODE_ENV: "test" }, () => assert.equal(clerkInviteLive(), false));
});

test("the mock Clerk adapter makes no invitation and says why", async () => {
  assert.equal(mockClerkInvite.live, false);
  const r = await mockClerkInvite.create({ email: "a@b.co", origin: ORIGIN });
  assert.equal(r.ok, false);
  assert.equal(!r.ok && r.reason, "off");
  assert.equal(await mockClerkInvite.revoke("inv_1"), false);
});

/* ---------------------------------------------- the shorter path, as rules */

test("opening a Key link: waitlist approvals skip the pitch screen, Share Key invites keep it, bad links explain themselves", () => {
  const ticket = "https://accounts.example.com/v1/tickets/accept?ticket=abc";
  const approved = { validity: "ok", waitlistApproval: true, signedIn: false, linkKind: "ticket", clerkUrl: ticket };
  // Approved from the waitlist, with a Clerk invitation: straight to Clerk's link (no pitch, no code).
  assert.deepEqual(inviteDestination(approved), { to: "clerk", url: ticket });
  // Same, but the link is a plain one (fallback): straight to the normal sign-up.
  assert.deepEqual(inviteDestination({ ...approved, linkKind: "plain", clerkUrl: null }), { to: "sign_up" });
  assert.deepEqual(inviteDestination({ ...approved, linkKind: "ticket", clerkUrl: null }), { to: "sign_up" });
  assert.deepEqual(inviteDestination({ ...approved, linkKind: null }), { to: "sign_up" }, "links made before this change");
  // Already signed in: just onward.
  assert.deepEqual(inviteDestination({ ...approved, signedIn: true }), { to: "onboarding" });
  // A member's Share Key invite keeps the pitch screen, signed in or not.
  assert.deepEqual(inviteDestination({ ...approved, waitlistApproval: false }), { to: "invite_page" });
  assert.deepEqual(inviteDestination({ ...approved, waitlistApproval: false, signedIn: true }), { to: "invite_page" });
  // Used, expired, revoked, unknown: the invite page says why. Nothing is skipped and no cookie is set.
  for (const validity of ["used", "expired", "revoked", "not_found", "malformed"]) assert.deepEqual(inviteDestination({ ...approved, validity }), { to: "invite_page" }, validity);
});

test("opening an approved Key signed out, when the email already has a login: sign-in, not sign-up", async () => {
  const ticket = "https://accounts.example.com/v1/tickets/accept?ticket=abc";
  const approved = { validity: "ok", waitlistApproval: true, signedIn: false, linkKind: "ticket", clerkUrl: ticket };
  // The pure rule.
  assert.deepEqual(inviteDestination({ ...approved, hasLogin: true }), { to: "sign_in" }, "not Clerk's sign-up ticket");
  assert.deepEqual(inviteDestination({ ...approved, linkKind: "plain", clerkUrl: null, hasLogin: true }), { to: "sign_in" });
  assert.deepEqual(inviteDestination({ ...approved, hasLogin: false }), { to: "clerk", url: ticket });
  assert.deepEqual(inviteDestination({ ...approved, hasLogin: null }), { to: "clerk", url: ticket });
  assert.deepEqual(inviteDestination({ ...approved, signedIn: true, hasLogin: true }), { to: "onboarding" }, "signed in wins");
  for (const validity of ["used", "expired", "revoked"]) assert.deepEqual(inviteDestination({ ...approved, validity, hasLogin: true }), { to: "invite_page" }, validity);

  // With the Clerk lookup injected: asked only when it matters.
  let asked = 0;
  const yes = async () => (asked++, true);
  assert.deepEqual(await resolveInviteDestination(approved, yes), { to: "sign_in" });
  assert.deepEqual(await resolveInviteDestination({ ...approved, linkKind: "plain", clerkUrl: null }, yes), { to: "sign_in" });
  assert.equal(asked, 2);
  assert.deepEqual(await resolveInviteDestination({ ...approved, signedIn: true }, yes), { to: "onboarding" });
  assert.deepEqual(await resolveInviteDestination({ ...approved, waitlistApproval: false }, yes), { to: "invite_page" });
  assert.deepEqual(await resolveInviteDestination({ ...approved, validity: "used" }, yes), { to: "invite_page" });
  assert.equal(asked, 2, "no Clerk call when signed in, for Share Keys, or for unusable Keys");
  // No login, or the lookup failing: the old path.
  assert.deepEqual(await resolveInviteDestination(approved, async () => false), { to: "clerk", url: ticket });
  assert.deepEqual(await resolveInviteDestination({ ...approved, linkKind: "plain", clerkUrl: null }, async () => { throw new Error("clerk down"); }), { to: "sign_up" });
});

test("clerkEmailHasLogin: asks the client with a clean email, answers false on anything odd, never calls real Clerk in tests", async () => {
  const seen: string[] = [];
  const client = { hasUserWithEmail: async (e: string) => (seen.push(e), e === "jules@example.com") };
  assert.equal(await clerkEmailHasLogin("  Jules@Example.com ", client), true);
  assert.deepEqual(seen, ["jules@example.com"]);
  assert.equal(await clerkEmailHasLogin("noa@example.com", client), false);
  assert.equal(await clerkEmailHasLogin(null, client), false);
  assert.equal(await clerkEmailHasLogin("not-an-email", client), false);
  assert.equal(seen.length, 2, "no call without a usable email");
  assert.equal(await clerkEmailHasLogin("a@b.co", { hasUserWithEmail: async () => { throw new Error("boom"); } }), false);
  assert.equal(await clerkEmailHasLogin("a@b.co"), false, "the real client is off while tests run");
});

test("the Key link route sends an existing login to sign-in with a way back to onboarding (where the Key is claimed)", () => {
  const src = fs.readFileSync(path.join(process.cwd(), "src/app/(key)/key/i/[token]/open/route.ts"), "utf8");
  assert.match(src, /resolveInviteDestination\(/);
  assert.match(src, /clerkEmailHasLogin\(/);
  assert.match(src, /keySignInRedirect\("\/key\/onboarding"\)/);
  assert.match(src, /res\.cookies\.set\(INVITE_COOKIE, token/);
});

test("onboarding: a waitlist approval starts on Pick your scent with the applied handle saved, and sees three steps; Share Key sees four", () => {
  assert.deepEqual(memberSeedFromApplication({ tiktok: "jules.marin", instagram: null, email: "jules@example.com" }), { tiktokHandle: "jules.marin", igHandle: null, onboardingStep: 2 });
  assert.deepEqual(memberSeedFromApplication({ tiktok: null, instagram: "noa.reyes", email: "noa@example.com" }), { tiktokHandle: null, igHandle: "noa.reyes", onboardingStep: 2 });
  // Nothing to carry (Share Key invite, or an application with no handle): the profile step stays.
  assert.equal(memberSeedFromApplication(null), null);
  assert.equal(memberSeedFromApplication({ tiktok: null, instagram: null, email: "x@y.co" }), null);
  assert.equal(memberSeedFromApplication(applicationPrefill({ inviterId: "33333333-3333-4333-8333-333333333333", waitlistId: null }, null)), null);

  // Waitlist approval, link first: two steps (link and code, then the optional scent). "Here's your link and code" is Step 1 of 2 with no Back; step 1 (profile) can't be reached.
  const approved = { skipsProfile: true };
  assert.deepEqual(onboardingSteps(approved, 2), { step: 2, shown: 1, of: 2, first: true, last: false });
  assert.deepEqual(onboardingSteps(approved, 3), { step: 3, shown: 2, of: 2, first: false, last: true });
  assert.deepEqual(onboardingSteps(approved, 1), { step: 2, shown: 1, of: 2, first: true, last: false });
  // A trial member: one screen, the link and code, and it is the last (no free scent until their first sale).
  assert.deepEqual(onboardingSteps({ skipsProfile: true, skipsScent: true }, 3), { step: 2, shown: 1, of: 1, first: true, last: true });
  // Share Key invite: three (handles, link and code, scent).
  const invited = { skipsProfile: false };
  assert.deepEqual(onboardingSteps(invited, 1), { step: 1, shown: 1, of: 3, first: true, last: false });
  assert.deepEqual(onboardingSteps(invited, 2), { step: 2, shown: 2, of: 3, first: false, last: false });
  assert.deepEqual(onboardingSteps(invited, 3), { step: 3, shown: 3, of: 3, first: false, last: true });
  // Nothing past the last screen (an old "step 4 · Your path" link lands on the last one), nothing before the first.
  assert.deepEqual(onboardingSteps(invited, 4), { step: 3, shown: 3, of: 3, first: false, last: true });
  assert.deepEqual(onboardingSteps(invited, 9), { step: 3, shown: 3, of: 3, first: false, last: true });
  assert.deepEqual(onboardingSteps(approved, 0), { step: 2, shown: 1, of: 2, first: true, last: false });
});

test("waitlist form: a pasted profile link names its own platform and is cut down to the handle", () => {
  const p = (raw: string, chosen = "tiktok") => {
    const r = parseHandleInput(raw, chosen);
    return [r.handle, r.platform, r.detected];
  };
  // Instagram links win over the TikTok toggle (which is the default).
  assert.deepEqual(p("https://www.instagram.com/Inez.In.Bloom/"), ["inez.in.bloom", "instagram", true]);
  assert.deepEqual(p("instagram.com/inez.in.bloom?igsh=abc123"), ["inez.in.bloom", "instagram", true]);
  assert.deepEqual(p("https://instagram.com/inez_ortiz/reels/"), ["inez_ortiz", "instagram", true]);
  // TikTok links win over the Instagram toggle.
  assert.deepEqual(p("https://www.tiktok.com/@Jordan.Wears", "instagram"), ["jordan.wears", "tiktok", true]);
  assert.deepEqual(p("tiktok.com/@jordan.wears/video/7301234567890?lang=en", "instagram"), ["jordan.wears", "tiktok", true]);
  assert.deepEqual(p("https://m.tiktok.com/@jordan.wears?_t=8abc"), ["jordan.wears", "tiktok", true]);
  // A link with no handle in it (a post, a short share link) is not guessed at.
  assert.deepEqual(p("https://www.instagram.com/p/Cxyz123/"), [null, "instagram", true]);
  assert.deepEqual(p("https://vm.tiktok.com/ZMabc123/"), [null, "tiktok", true]);
  assert.deepEqual(p("https://example.com/jules"), [null, "tiktok", false]);
  // A plain handle keeps whatever the toggle says.
  assert.deepEqual(p("@Jordan.Wears"), ["jordan.wears", "tiktok", false]);
  assert.deepEqual(p("  jordan_wears  ", "instagram"), ["jordan_wears", "instagram", false]);
  assert.deepEqual(p("@jordan.wears/"), ["jordan.wears", "tiktok", false]);
  assert.deepEqual(p(""), [null, "tiktok", false]);
  assert.deepEqual(p("@"), [null, "tiktok", false]);
  assert.deepEqual(parseHandleInput(null, null), { handle: null, platform: "tiktok", detected: false });
  // Nothing odd survives into the handle.
  assert.match(String(p("https://www.tiktok.com/@<script>alert(1)</script>")[0]), /^[a-z0-9._]+$/);
});

/* ------------------------------------------------------------ the migration */

test("migration 0011 only adds to key_invites and is safe to run on a live database, twice", () => {
  const sql = fs.readFileSync(path.join(__dirname, "..", "drizzle", "0011_key_approval_email.sql"), "utf8");
  const statements = sql
    .split("--> statement-breakpoint")
    .map((s) => s.replace(/^\s*--.*$/gm, "").trim())
    .filter(Boolean);
  assert.equal(statements.length, 10);
  for (const s of statements) {
    assert.doesNotMatch(s, /\b(DROP|DELETE|TRUNCATE|RENAME|NOT NULL|ALTER COLUMN)\b/i, s);
    const tables = [...s.matchAll(/"(key_[a-z_]+|[a-z_]+)"\s*(?:AS|ADD|USING|SET|\()/g)].map((m) => m[1]);
    assert.ok(/^(ALTER TABLE "key_invites" ADD COLUMN IF NOT EXISTS|CREATE INDEX IF NOT EXISTS "key_invites_waitlist_idx" ON "key_invites"|UPDATE "key_invites")/.test(s), s);
    assert.ok(tables.every((t) => t.startsWith("key_")), s);
  }
  assert.match(statements[9], /WHERE i\."waitlist_id" IS NULL/);
  for (const col of ["waitlist_id", "email_status", "email_error", "emailed_at", "link_kind", "link_note", "clerk_invitation_id", "clerk_invitation_url"]) assert.ok(sql.includes(`ADD COLUMN IF NOT EXISTS "${col}"`), col);
  const journal = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "drizzle", "meta", "_journal.json"), "utf8")) as { entries: Array<{ idx: number; tag: string; when: number }> };
  // Later migrations follow it (0013, 0014, 0016 …): find it by name instead of assuming it is the last one.
  const at = journal.entries.findIndex((e) => e.tag === "0011_key_approval_email");
  assert.ok(at > 0, "0011 is in the journal");
  assert.ok(journal.entries[at].when > journal.entries[at - 1].when, "runs after 0010");
});
