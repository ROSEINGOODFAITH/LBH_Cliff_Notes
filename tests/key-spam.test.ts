/**
 * The apply form's bot checks (spam.ts, Dec 10 2026): each check on its own, and the verdict.
 * Pure: no DB, no network (Turnstile uses a fake fetch).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  checkFormStamp,
  clientIp,
  dottyGmail,
  formSecret,
  gibberishHandle,
  hashFor,
  randomEmailLocal,
  signFormStamp,
  spamReasonLabel,
  spamVerdict,
  turnstileKeys,
  verifyTurnstile,
  SPAM_REASON_LABELS,
  type ScreenInput,
} from "../src/lib/key/spam";

const SECRET = formSecret("sk_test_example")!;
const T0 = Date.parse("2026-12-10T08:00:00Z");

/* ---------------------------------------------------------- fill time */

test("form stamp: signed with a key derived from the app secret; ok after 4 s, too fast before, too old after a day", () => {
  assert.ok(SECRET.length === 32);
  assert.notDeepEqual(SECRET, Buffer.from("sk_test_example"), "derived, not the secret itself");
  const stamp = signFormStamp(T0, SECRET);
  assert.match(stamp, /^\d+\.[A-Za-z0-9_-]+$/);
  assert.equal(checkFormStamp(stamp, T0 + 4_000, SECRET), "ok");
  assert.equal(checkFormStamp(stamp, T0 + 60_000, SECRET), "ok");
  assert.equal(checkFormStamp(stamp, T0 + 3_999, SECRET), "too_fast");
  assert.equal(checkFormStamp(stamp, T0 + 500, SECRET), "too_fast");
  assert.equal(checkFormStamp(stamp, T0 - 60_000, SECRET), "too_fast", "a stamp from the future");
  assert.equal(checkFormStamp(stamp, T0 + 24 * 3_600_000, SECRET), "ok");
  assert.equal(checkFormStamp(stamp, T0 + 24 * 3_600_000 + 1, SECRET), "too_old");
});

test("form stamp: missing, forged, or signed with another key = suspicious; no secret at all = skipped (never held for it)", () => {
  const stamp = signFormStamp(T0, SECRET);
  assert.equal(checkFormStamp(null, T0 + 10_000, SECRET), "stamp_missing");
  assert.equal(checkFormStamp("", T0 + 10_000, SECRET), "stamp_missing");
  assert.equal(checkFormStamp("garbage", T0 + 10_000, SECRET), "stamp_invalid");
  // An older time with the same signature (a bot trying to look slow).
  const [, sig] = stamp.split(".");
  assert.equal(checkFormStamp(`${T0 - 60_000}.${sig}`, T0 + 10_000, SECRET), "stamp_invalid");
  assert.equal(checkFormStamp(signFormStamp(T0, formSecret("another")!), T0 + 10_000, SECRET), "stamp_invalid");
  assert.equal(checkFormStamp(stamp, T0 + 10_000, null), "skipped");
  assert.equal(signFormStamp(T0, null), "");
  assert.equal(formSecret(""), null);
});

/* ----------------------------------------------------------------- IP */

test("client IP: the first hop of x-forwarded-for, else x-real-ip; kept only as a keyed hash", () => {
  const h = (o: Record<string, string>) => ({ get: (k: string) => o[k] ?? null });
  assert.equal(clientIp(h({ "x-forwarded-for": "203.0.113.7, 10.0.0.1, 10.0.0.2" })), "203.0.113.7");
  assert.equal(clientIp(h({ "x-forwarded-for": " 2001:db8::1 " })), "2001:db8::1");
  assert.equal(clientIp(h({ "x-real-ip": "198.51.100.4" })), "198.51.100.4");
  assert.equal(clientIp(h({})), null);
  const a = hashFor("ip", "203.0.113.7", SECRET)!;
  assert.equal(a, hashFor("ip", "203.0.113.7", SECRET), "stable");
  assert.ok(!a.includes("203"), "never the raw IP");
  assert.notEqual(a, hashFor("email", "203.0.113.7", SECRET), "IP and email hashes never collide");
  assert.equal(hashFor("email", "Ana@Example.com", SECRET), hashFor("email", "ana@example.com", SECRET), "email case does not matter");
  assert.equal(hashFor("ip", null, SECRET), null);
});

/* ---------------------------------------------------------- heuristics */

const REAL_HANDLES = [
  "laurel.bathhouse",
  "jess_smells_good",
  "kate.renko34",
  "mrsbrightstrength",
  "thebeautychronicles",
  "lightstrength",
  "nightshademakeup",
  "kirschsteinbeauty",
  "tiffanyschwartz",
  "borschtlover",
  "psychrhythm",
  "twelfthsymphony",
  "catchphrase_queen",
  "skincarebyhyram",
  "glowwithkristinaa",
  "scentsbysamantha",
  "perfumeaddict22",
  "iraqgirl",
  "quinnquartz",
  "bbyxkatie",
  "lipsxkiss",
  "katiexmakeup",
  "dvsxquad",
  "zzzsleepyhead",
  "mixxeddmakeup",
  "vlogsbymj",
  "jj_wxyz",
  "x",
  "",
];

test("random-looking handle: real-looking handles pass (conservative), random letters are caught", () => {
  for (const h of REAL_HANDLES) assert.equal(gibberishHandle(h), false, `real handle flagged: ${h}`);
  for (const h of ["koqkoytndoqtsdwrkgymd", "@koqkoytndoqtsdwrkgymd", "xjqwplmzrtvb", "pqowieurytlaksjdh", "zmxncbvlaksjdhfg", "lkjhgfdsamnbvcxz", "hgfrtdsxwqaz"]) {
    assert.equal(gibberishHandle(h), true, `bot handle missed: ${h}`);
  }
  assert.equal(gibberishHandle(null), false);
});

test("Gmail with 3+ dots in its name is held; 2 dots, other domains and the +tag are fine", () => {
  assert.equal(dottyGmail("i.j.ugugu.x.a.2.63@gmail.com"), true);
  assert.equal(dottyGmail("a.b.c.d@googlemail.com"), true);
  assert.equal(dottyGmail("kate.renko34@gmail.com"), false);
  assert.equal(dottyGmail("mary.ann.smith@gmail.com"), false);
  assert.equal(dottyGmail("a.b.c.d@outlook.com"), false, "only Gmail ignores dots");
  assert.equal(dottyGmail("kate@gmail.com+a.b.c"), false);
  assert.equal(dottyGmail("kate+a.b.c.d@gmail.com"), false, "the +tag is not the name");
  assert.equal(dottyGmail(null), false);
});

test("random-looking email name: caught; ordinary names (and Gmail dots taken out first) pass", () => {
  assert.equal(randomEmailLocal("koqkoytndoqtsdwrkgymd@yahoo.com"), true);
  assert.equal(randomEmailLocal("k.o.q.k.o.y.t.n.d.o.q.t.s.d.w.r.k@gmail.com"), true, "Gmail's dots do not hide it");
  for (const e of ["kate.renko34@gmail.com", "jess.smells.good@icloud.com", "laurel@laurelbathhouse.com", "tiffanyschwartz1990@gmail.com", "i.j.ugugu.x.a.2.63@gmail.com"]) {
    assert.equal(randomEmailLocal(e), false, e);
  }
});

/* ------------------------------------------------------------- verdict */

const clean: ScreenInput = {
  honeypot: null,
  stamp: "ok",
  rate: { ipLastHour: 0, ipTrialsLastDay: 0, emailLastHour: 0 },
  handle: "kate.renko34",
  email: "kate.renko34@gmail.com",
  wouldTrial: true,
  turnstile: "off",
};

test("verdict: a normal application is clean; handle/email mismatch alone is not a signal", () => {
  assert.deepEqual(spamVerdict(clean), { kind: "clean", reasons: [] });
  assert.deepEqual(spamVerdict({ ...clean, handle: "jess_smells_good", email: "someone.else@outlook.com" }).kind, "clean");
  assert.deepEqual(spamVerdict({ ...clean, stamp: "skipped", rate: null, turnstile: "error" }).kind, "clean", "nothing to check is never held");
});

test("verdict: the honeypot wins outright (silent), whatever else", () => {
  assert.deepEqual(spamVerdict({ ...clean, honeypot: "http://spam.example", handle: "koqkoytndoqtsdwrkgymd" }), { kind: "honeypot", reasons: ["honeypot"] });
  assert.equal(spamVerdict({ ...clean, honeypot: "   " }).kind, "clean", "whitespace only is not a hit");
});

test("verdict: each other check holds on its own, with its reason", () => {
  const one = (p: Partial<ScreenInput>) => spamVerdict({ ...clean, ...p }).reasons;
  assert.deepEqual(one({ stamp: "too_fast" }), ["too_fast"]);
  assert.deepEqual(one({ stamp: "stamp_missing" }), ["stamp_missing"]);
  assert.deepEqual(one({ stamp: "stamp_invalid" }), ["stamp_invalid"]);
  assert.deepEqual(one({ stamp: "too_old" }), ["too_old"]);
  // 3 per IP per hour: the 4th is held.
  assert.deepEqual(one({ rate: { ipLastHour: 2, ipTrialsLastDay: 0, emailLastHour: 0 } }), []);
  assert.deepEqual(one({ rate: { ipLastHour: 3, ipTrialsLastDay: 0, emailLastHour: 0 } }), ["rate_ip"]);
  // 1 trial per IP per day: a 2nd would-be trial is held; an application with proofs is not.
  assert.deepEqual(one({ rate: { ipLastHour: 1, ipTrialsLastDay: 1, emailLastHour: 0 } }), ["rate_ip_trial"]);
  assert.deepEqual(one({ rate: { ipLastHour: 1, ipTrialsLastDay: 1, emailLastHour: 0 }, wouldTrial: false }), []);
  // The same email: a 3rd send within the hour is held.
  assert.deepEqual(one({ rate: { ipLastHour: 0, ipTrialsLastDay: 0, emailLastHour: 1 } }), []);
  assert.deepEqual(one({ rate: { ipLastHour: 0, ipTrialsLastDay: 0, emailLastHour: 2 } }), ["rate_email"]);
  assert.deepEqual(one({ handle: "koqkoytndoqtsdwrkgymd" }), ["handle_random"]);
  assert.deepEqual(one({ email: "i.j.ugugu.x.a.2.63@gmail.com" }), ["gmail_dots"]);
  assert.deepEqual(one({ email: "koqkoytndoqtsdwrkgymd@yahoo.com" }), ["email_random"]);
  assert.deepEqual(one({ turnstile: "fail" }), [], "a failed Cloudflare check alone never holds (real phones fail it)");
  assert.deepEqual(one({ turnstile: "fail", handle: "koqkoytndoqtsdwrkgymd" }), ["handle_random", "turnstile"]);
  assert.deepEqual(one({ turnstile: "error" }), [], "Cloudflare unreachable: not held for it");
  // The overnight bots: several at once.
  const bot = spamVerdict({ ...clean, stamp: "stamp_missing", handle: "koqkoytndoqtsdwrkgymd", email: "i.j.ugugu.x.a.2.63@gmail.com" });
  assert.equal(bot.kind, "suspect");
  assert.deepEqual(bot.reasons, ["stamp_missing", "handle_random", "gmail_dots"]);
  for (const r of bot.reasons) assert.notEqual(spamReasonLabel(r), r, "every reason has Back Room words");
  assert.ok(Object.keys(SPAM_REASON_LABELS).includes("team"));
});

/* ----------------------------------------------------------- Turnstile */

test("Turnstile: on only when both keys are set", () => {
  assert.equal(turnstileKeys({}), null);
  assert.equal(turnstileKeys({ NEXT_PUBLIC_TURNSTILE_SITE_KEY: "0x4AAA" }), null);
  assert.equal(turnstileKeys({ TURNSTILE_SECRET_KEY: "0x4BBB" }), null);
  assert.equal(turnstileKeys({ NEXT_PUBLIC_TURNSTILE_SITE_KEY: " ", TURNSTILE_SECRET_KEY: "0x4BBB" }), null);
  assert.deepEqual(turnstileKeys({ NEXT_PUBLIC_TURNSTILE_SITE_KEY: "0x4AAA", TURNSTILE_SECRET_KEY: "0x4BBB" }), { siteKey: "0x4AAA", secret: "0x4BBB" });
});

test("Turnstile: verified server side; off without a secret, fail without a token or when Cloudflare says no, error when unreachable", async () => {
  const calls: Array<{ url: string; body: URLSearchParams }> = [];
  const fake = (answer: unknown, status = 200) =>
    (async (url: string, init: { body: URLSearchParams }) => {
      calls.push({ url, body: init.body });
      return new Response(JSON.stringify(answer), { status });
    }) as unknown as typeof fetch;
  assert.equal(await verifyTurnstile("tok", "203.0.113.7", { secret: null, fetch: fake({ success: true }) }), "off");
  assert.equal(calls.length, 0, "never called when off");
  assert.equal(await verifyTurnstile(null, null, { secret: "s", fetch: fake({ success: true }) }), "fail");
  assert.equal(calls.length, 0, "no token: no call needed");
  assert.equal(await verifyTurnstile("tok", "203.0.113.7", { secret: "s", fetch: fake({ success: true }) }), "ok");
  assert.equal(calls[0].url, "https://challenges.cloudflare.com/turnstile/v0/siteverify");
  assert.equal(calls[0].body.get("secret"), "s");
  assert.equal(calls[0].body.get("response"), "tok");
  assert.equal(calls[0].body.get("remoteip"), "203.0.113.7");
  assert.equal(await verifyTurnstile("tok", null, { secret: "s", fetch: fake({ success: false, "error-codes": ["invalid-input-response"] }) }), "fail");
  assert.equal(await verifyTurnstile("tok", null, { secret: "s", fetch: fake({}, 500) }), "error");
  const boom = (async () => {
    throw new Error("network down");
  }) as unknown as typeof fetch;
  assert.equal(await verifyTurnstile("tok", null, { secret: "s", fetch: boom }), "error");
});
