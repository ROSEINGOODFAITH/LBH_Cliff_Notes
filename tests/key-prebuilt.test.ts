/**
 * Pre-built accounts ("Add a creator"), carried-over codes and a member's own
 * commission rate. Everything here runs against in-memory stand-ins: no
 * database, no email, no Clerk, no Shopify. Every name, email and code below
 * is invented.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { buildApprovalEmail, type KeyEmailAdapter, type KeyEmailMessage } from "../src/lib/key/adapters";
import { approveWaitlistEntry, emailOutcome, SENT_BY_HAND, type ApprovalInvite, type ApprovalStore, type WaitlistEntry } from "../src/lib/key/approval";
import { KEY_CONFIG } from "../src/lib/key/config";
import { codeEarnsCredit, judgeAttribution } from "../src/lib/key/leak";
import { commissionCents, refundReversal } from "../src/lib/key/money";
import {
  addPrebuilt,
  byHandMailer,
  CARRIED_CODE_HINT,
  claimPreset,
  discountPercentBps,
  linkNeedsShopifyCode,
  movedConfirmation,
  movedState,
  normalizeCarriedCode,
  normalizeDiscountId,
  parsePrebuiltForm,
  perPostWordOf,
  prebuiltTags,
  presetWordCandidates,
  shopifyCodeForNewLink,
  shopperOfferLabel,
  SIMPLE_AFFILIATE_DONE_LABEL,
  SIMPLE_AFFILIATE_REMINDER,
  wordCollidesWithCode,
  type CarriedCode,
  type PrebuiltInput,
  type PrebuiltStore,
  type Preset,
} from "../src/lib/key/prebuilt";
import { MAX_MEMBER_RATE_BPS, memberCommissionCents, memberRate, memberRates, parseRatePercent, rateInputValue, rateLabel, ratesSummary } from "../src/lib/key/rates";
import { extractAttribution } from "../src/lib/key/shopify-order";
import { codeFor } from "../src/lib/key/vanity";

const ORIGIN = "https://lbh-cliff-notes.vercel.app";
const count = (hay: string, needle: string) => hay.split(needle).length - 1;
const visible = (html: string) => html.replace(/<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]*>/g, " ").replace(/&nbsp;|&middot;/g, " ").replace(/&rsquo;/g, "'").replace(/\s+/g, " ");

/* ------------------------------------------------------------ a small world */

interface Member {
  id: string;
  email: string;
  handle: string;
  vanity: string | null;
  commissionRateBps: number | null;
  ultaReceiptRateBps: number | null;
}
interface LinkRow {
  memberId: string;
  slug: string;
  code: string;
  carriedFrom: string | null;
  carriedDiscountId: string | null;
  carriedPercentBps: number | null;
  shopifyDiscountId: string | null;
  expiresAt: Date | null;
}
interface PreRow extends Omit<PrebuiltInput, "wordCandidates" | "emailNow" | "name" | "email" | "tiktokHandle" | "igHandle"> {
  waitlistId: string;
  memberId: string | null;
  by: string;
}

/** In-memory stand-in for the database, the mailer and the Shopify adapter. */
function world(send: KeyEmailAdapter["send"] = async () => ({ sent: true, ref: "gmail-1" })) {
  const members: Member[] = [];
  const links: LinkRow[] = [];
  const waitlist = new Map<string, WaitlistEntry & { name: string | null }>();
  const invites = new Map<string, ApprovalInvite>();
  const pres: PreRow[] = [];
  const sent: KeyEmailMessage[] = [];
  const shopifyCreated: string[] = [];
  let n = 0;
  const uuid = () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`;

  const shopify = {
    async createDiscountCode(d: { code: string }) {
      shopifyCreated.push(d.code);
      return { ok: true, ref: `mock-discount-${d.code}` };
    },
  };
  const mailer: KeyEmailAdapter = {
    live: true,
    async send(msg) {
      sent.push(msg);
      return send(msg);
    },
  };

  const holding = (p: PreRow) => waitlist.get(p.waitlistId)?.status !== "declined" && (!p.memberId || !members.find((m) => m.id === p.memberId)?.vanity);
  const emailOf = (p: PreRow) => waitlist.get(p.waitlistId)!.email;

  const store: PrebuiltStore = {
    async memberByEmail(email) {
      const m = members.find((x) => x.email.toLowerCase() === email.toLowerCase());
      return m ? { label: m.handle } : null;
    },
    async waitlistByEmail(email) {
      const w = [...waitlist.values()].find((x) => x.email.toLowerCase() === email.toLowerCase());
      if (!w) return null;
      const inv = w.inviteId ? invites.get(w.inviteId) : null;
      return { id: w.id, status: w.status, inviteId: w.inviteId, joined: inv?.status === "used" };
    },
    async codeOwner(code, exceptEmail) {
      const CODE = code.toUpperCase();
      const link = links.find((l) => l.code.toUpperCase() === CODE);
      if (link) return { label: members.find((m) => m.id === link.memberId)!.handle, pending: false };
      const p = pres.find((x) => holding(x) && emailOf(x) !== exceptEmail && ((x.code ?? "").toUpperCase() === CODE || (!x.code && (x.word ?? "").toUpperCase() === CODE)));
      return p ? { label: emailOf(p), pending: true } : null;
    },
    async wordOwner(word, exceptEmail) {
      const w = word.toLowerCase();
      const m = members.find((x) => x.vanity === w);
      if (m) return { label: m.handle, pending: false };
      const link = links.find((l) => l.code.toUpperCase() === w.toUpperCase() || (l.carriedFrom && wordCollidesWithCode(w, l.code)));
      if (link) return { label: members.find((x) => x.id === link.memberId)!.handle, pending: false };
      const p = pres.find((x) => holding(x) && emailOf(x) !== exceptEmail && (x.word === w || (x.code ?? "").toUpperCase() === w.toUpperCase() || (x.code ? wordCollidesWithCode(w, x.code) : false)));
      return p ? { label: emailOf(p), pending: true } : null;
    },
    async save(entry, existingWaitlistId) {
      let id = existingWaitlistId;
      if (!id) {
        id = uuid();
        waitlist.set(id, { id, name: entry.name, email: entry.email, tiktokHandle: entry.tiktokHandle, igHandle: entry.igHandle, status: "new", inviteId: null });
      }
      const { wordCandidates: _c, emailNow: _e, name: _n, email: _m, tiktokHandle: _t, igHandle: _i, ...preset } = entry;
      const at = pres.findIndex((p) => p.waitlistId === id);
      const row: PreRow = { ...preset, waitlistId: id, memberId: null };
      if (at >= 0) pres[at] = row;
      else pres.push(row);
      return { waitlistId: id, inviteId: waitlist.get(id)!.inviteId };
    },
  };

  /** What approvalStore.getWaitlist does in the app: the entry, plus what the email needs to know about a pre-built person. */
  const approval: ApprovalStore = {
    async getWaitlist(id) {
      const w = waitlist.get(id);
      const p = pres.find((x) => x.waitlistId === id);
      return w ? { ...w, prebuilt: p ? { code: p.code, linkRate: p.commissionRateBps === null ? null : p.commissionRateBps / 10_000, ultaRate: p.ultaReceiptRateBps === null ? null : p.ultaReceiptRateBps / 10_000 } : null } : null;
    },
    async getInvite(id) {
      const i = invites.get(id);
      return i ? { ...i } : null;
    },
    async createInvite(entry) {
      const id = uuid();
      const invite: ApprovalInvite = { id, token: `Token${String(n).padStart(4, "0")}xxxxxxxxxxxxxxxxxxxxxxx`, status: "open", expiresAt: new Date("2026-12-13T20:43:00Z"), usedAt: null, inviterId: null, waitlistId: entry.id, emailStatus: null, emailError: null, emailedAt: null };
      invites.set(id, invite);
      return { ...invite };
    },
    async swapInvite(waitlistId, expected, next) {
      const w = waitlist.get(waitlistId);
      if (!w || (w.inviteId ?? null) !== (expected ?? null)) return false;
      w.inviteId = next;
      w.status = "invited";
      return true;
    },
    async retireInvite(id) {
      const i = invites.get(id);
      if (i && i.status === "open" && i.emailStatus === null) i.status = "revoked";
    },
    async retireOlderInvites(waitlistId, keep) {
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
      const i = invites.get(id);
      if (i) Object.assign(i, { linkKind: link.kind, linkNote: link.note, clerkInvitationId: link.clerkInvitationId, clerkInvitationUrl: link.clerkInvitationUrl });
    },
    async claimEmail(id) {
      const i = invites.get(id);
      if (!i || i.emailStatus !== null) return false;
      i.emailStatus = "sending";
      return true;
    },
    async recordEmail(id, r) {
      const i = invites.get(id);
      if (i) Object.assign(i, { emailStatus: r.status, emailError: r.error, emailedAt: r.status === "sent" ? r.at : null });
    },
  };

  /** "Add a creator", wired the way prebuilt-service.ts wires it: the real approval flow, the real email builder. */
  const add = (fields: Parameters<typeof parsePrebuiltForm>[0]) => {
    const parsed = parsePrebuiltForm(fields);
    if (!parsed.ok) return Promise.resolve(parsed);
    return addPrebuilt(parsed.value, "team@example.com", {
      store,
      approve: (waitlistId, expectedInviteId, emailNow) => approveWaitlistEntry({ waitlistId, expectedInviteId, origin: ORIGIN }, { store: approval, mailer: emailNow ? mailer : byHandMailer, sleep: async () => {} }),
    });
  };

  /** Sign-up: the person opens their Key and becomes a member (rates copied, entry tied to them), as service.ts + prebuilt-store.ts do. */
  const signUp = (email: string, handle: string): { member: Member; preset: Preset | null } => {
    const w = [...waitlist.values()].find((x) => x.email === email)!;
    invites.get(w.inviteId!)!.status = "used";
    const p = pres.find((x) => x.waitlistId === w.id) ?? null;
    const member: Member = { id: uuid(), email, handle, vanity: null, commissionRateBps: p?.commissionRateBps ?? null, ultaReceiptRateBps: p?.ultaReceiptRateBps ?? null };
    members.push(member);
    if (p) p.memberId = member.id;
    const preset: Preset | null = p && (p.code || p.word) ? { code: p.code, word: p.word, carriedFrom: p.code ? (p.fromSimpleAffiliate ? "simple_affiliate" : "existing") : null, discountId: p.shopifyDiscountId, percentBps: p.discountPercentBps } : null;
    return { member, preset };
  };

  /** The claim's database side, as prebuilt-service.ts wires it. issueMainLink is service.ts → issueLink: insert, then shopifyCodeForNewLink. */
  const claimDeps = (member: Member) => ({
    async wordTaken(word: string) {
      if (members.some((m) => m.id !== member.id && m.vanity === word)) return true;
      if (links.some((l) => l.memberId !== member.id && l.code === codeFor(word))) return true;
      if (pres.some((p) => holding(p) && p.memberId !== member.id && (p.word === word || (p.code ?? "") === word.toUpperCase() || (p.code ? wordCollidesWithCode(word, p.code) : false)))) return true;
      return links.some((l) => l.memberId !== member.id && l.carriedFrom && wordCollidesWithCode(word, l.code));
    },
    async setWord(word: string | null) {
      if (word && members.some((m) => m.id !== member.id && m.vanity === word)) return false;
      member.vanity = word;
      return true;
    },
    async issueMainLink(v: { word: string; code: string; carried: CarriedCode | null }) {
      if (links.some((l) => l.code === v.code)) return null; // the unique index on the code
      const link: LinkRow = { memberId: member.id, slug: v.word, code: v.code, carriedFrom: v.carried?.from ?? null, carriedDiscountId: v.carried?.discountId ?? null, carriedPercentBps: v.carried?.percentBps ?? null, shopifyDiscountId: null, expiresAt: null };
      links.push(link);
      link.shopifyDiscountId = await shopifyCodeForNewLink(link, shopify);
      return { code: link.code };
    },
    notes: [] as string[],
    async note(text: string) {
      this.notes.push(text);
    },
  });

  const existingMember = (handle: string, word: string, email = `${word}@example.com`) => {
    const m: Member = { id: uuid(), email, handle, vanity: word, commissionRateBps: null, ultaReceiptRateBps: null };
    members.push(m);
    links.push({ memberId: m.id, slug: word, code: codeFor(word), carriedFrom: null, carriedDiscountId: null, carriedPercentBps: null, shopifyDiscountId: `mock-discount-${codeFor(word)}`, expiresAt: null });
    return m;
  };

  return { members, links, waitlist, invites, pres, sent, shopifyCreated, store, add, signUp, claimDeps, existingMember };
}

const SUNNY = { name: "Sunny Vale", email: "sunny@example.com", tiktok: "@sunny.vale", code: "sunny10", discount: "10% off", linkRate: "35", shopifyDiscountId: "gid://shopify/DiscountCodeNode/1234567890" };

/* ------------------------------------------------------------ add a creator */

test("add a creator: a pre-approved invite, exactly like a waitlist approval, with the code and rates pre-set", async () => {
  const w = world();
  const res = await w.add(SUNNY);
  assert.equal(res.ok, true);
  if (!res.ok) return;

  // The same pre-approved entry Approve makes: on the waitlist, marked invited, with one open one-time link tied to it.
  const entry = [...w.waitlist.values()][0];
  assert.equal(entry.email, "sunny@example.com");
  assert.equal(entry.tiktokHandle, "sunny.vale", "the handle carries into their profile, as an application's does");
  assert.equal(entry.status, "invited");
  const invite = w.invites.get(res.inviteId)!;
  assert.equal(entry.inviteId, invite.id);
  assert.equal(invite.status, "open");
  assert.equal(invite.waitlistId, entry.id);
  assert.equal(invite.inviterId, null, "a house invite: it spends nobody's Key");

  // What was pre-set.
  const pre = w.pres[0];
  assert.equal(pre.code, "SUNNY10", "the code is stored uppercase");
  assert.equal(pre.word, "sunnyvale", "from the handle. Not \"sunny\": that word's post 10 would ask for the code SUNNY10 too");
  assert.equal(pre.commissionRateBps, 3500);
  assert.equal(pre.ultaReceiptRateBps, null, "no Ulta rate typed: the standard one applies");
  assert.equal(pre.shopifyDiscountId, "gid://shopify/DiscountCodeNode/1234567890");
  assert.equal(pre.discountNote, "10% off");
  assert.equal(pre.discountPercentBps, 1000);
  assert.equal(pre.fromSimpleAffiliate, true);
  assert.equal(pre.by, "team@example.com");

  // The email went through the same adapter, once, and the page reads "Emailed to …".
  assert.equal(w.sent.length, 1);
  assert.equal(w.sent[0].to, "sunny@example.com");
  assert.equal(res.email, "sent");
  assert.deepEqual(emailOutcome(invite, entry.email), { tone: "ok", headline: "Emailed to sunny@example.com", detail: null });
  assert.equal(count(w.sent[0].text, `${ORIGIN}/key/i/${invite.token}`), 1);
  assert.match(w.sent[0].text, /You've been selling with us already\./);
  assert.match(w.sent[0].text, /Your code SUNNY10 still works\. Nothing changes for your audience\./);
  assert.match(w.sent[0].text, /35% through your link, 25% on Ulta receipts\./, "their own rate, not the standard 15%");

  // Nothing was created in Shopify by adding them.
  assert.deepEqual(w.shopifyCreated, []);
});

test("add a creator: a letters-only code becomes the link word, and an explicit word wins", async () => {
  const w = world();
  const a = await w.add({ email: "mira@example.com", code: "MIRAGLOW" });
  assert.equal(a.ok && a.word, "miraglow");
  const b = await w.add({ email: "tess@example.com", instagram: "https://www.instagram.com/tess.makes/", code: "TESS15", word: "Tessie" });
  assert.equal(b.ok && b.word, "tessie");
  assert.equal([...w.waitlist.values()][1].igHandle, "tess.makes", "a pasted profile link is cut down to the handle");
  const c = await w.add({ email: "nohandle@example.com" });
  assert.equal(c.ok, true, "email alone is enough: they are asked for a handle at sign-up");
  assert.equal(c.ok && c.code, null);
});

test("add a creator with \"Email them now\" off: only the link is made, nothing is sent, and the page says so", async () => {
  const w = world();
  const res = await w.add({ ...SUNNY, emailNow: false });
  assert.equal(res.ok, true);
  if (!res.ok) return;
  assert.equal(w.sent.length, 0, "the real mailer was never called");
  const invite = w.invites.get(res.inviteId)!;
  assert.equal(invite.status, "open", "the link exists and works");
  assert.equal(invite.linkKind, "plain", "not emailed, so nobody proved the address: normal sign-up");
  assert.equal(invite.emailError, SENT_BY_HAND);
  assert.deepEqual(emailOutcome(invite, "sunny@example.com"), { tone: "warn", headline: "Not emailed — copy the link and send it yourself", detail: "You chose to send this one yourself." });
  assert.deepEqual(await byHandMailer.send({ to: "x@example.com", subject: "s", text: "t", html: "h" }), { sent: false, reason: SENT_BY_HAND });
  assert.equal(byHandMailer.live, false);
});

test("add a creator: when the email cannot go out, the entry and the link are kept and the page shows the copy-the-link fallback", async () => {
  const w = world(async () => ({ sent: false, reason: "Gmail isn't connected on this site." }));
  const res = await w.add(SUNNY);
  assert.equal(res.ok, true, "a failed email never loses the person or their Key");
  if (!res.ok) return;
  assert.equal(res.email, "failed");
  const invite = w.invites.get(res.inviteId)!;
  assert.equal(invite.status, "open");
  assert.equal([...w.waitlist.values()][0].status, "invited");
  assert.equal(w.pres[0].code, "SUNNY10");
  assert.deepEqual(emailOutcome(invite, "sunny@example.com"), { tone: "warn", headline: "Couldn't email — copy the link and send it yourself", detail: "Gmail isn't connected on this site." });

  // If the Key itself could not be made, that is said plainly instead of showing an empty confirmation.
  const parsed = parsePrebuiltForm({ email: "other@example.com" });
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;
  const stuck = await addPrebuilt(parsed.value, "team@example.com", { store: w.store, approve: async () => ({ ok: false }) });
  assert.deepEqual(stuck, { ok: false, errors: ["They were saved, but their Key could not be made. Find them on the Waitlist and tap Approve."] });
});

/* ---------------------------------------------------------- duplicate guards */

test("duplicate guards: an email that is already a member, or already invited, is refused in plain words and nothing is saved", async () => {
  const w = world();
  w.existingMember("@jules.wears.it", "jules", "Jules@Example.com");
  const member = await w.add({ email: "jules@example.com", code: "JULESOLD" });
  assert.deepEqual(member, { ok: false, errors: ["jules@example.com is already a member (@jules.wears.it). Find them in Members & Keys."] });

  assert.equal((await w.add(SUNNY)).ok, true);
  const again = await w.add({ ...SUNNY, email: "SUNNY@example.com" });
  assert.deepEqual(again, { ok: false, errors: ["sunny@example.com already has a Key waiting. Find them on the Waitlist and tap Resend."] });
  assert.equal(w.waitlist.size, 1);
  assert.equal(w.pres.length, 1);
  assert.equal(w.sent.length, 1, "no second email");

  w.signUp("sunny@example.com", "@sunny.vale");
  const joined = await w.add({ ...SUNNY, email: "sunny@example.com" });
  assert.equal(joined.ok, false);
  assert.match(joined.ok ? "" : joined.errors[0], /already a member/);
});

test("duplicate guards: a code or link word that is someone else's is refused, whatever the letter case", async () => {
  const w = world();
  w.existingMember("@jules.wears.it", "jules");

  // Another member's main code, typed in lower case.
  const taken = await w.add({ email: "a@example.com", code: "jules" });
  assert.deepEqual(taken, { ok: false, errors: ["JULES already belongs to @jules.wears.it. A code can belong to one creator."] });
  // Looks like one of another member's per-post codes (JULES3).
  const perPost = await w.add({ email: "a@example.com", code: "Jules3" });
  assert.deepEqual(perPost, { ok: false, errors: ["JULES3 looks like one of @jules.wears.it's per-post codes, so it can't be carried over."] });
  // Another member's link word, typed with capitals.
  const word = await w.add({ email: "a@example.com", code: "FRESH20", word: "JULES" });
  assert.deepEqual(word, { ok: false, errors: ["The link word “jules” is taken (@jules.wears.it). Pick another."] });

  // A code set aside for someone who has not signed up yet.
  assert.equal((await w.add(SUNNY)).ok, true);
  const pending = await w.add({ email: "b@example.com", code: "Sunny10" });
  assert.deepEqual(pending, { ok: false, errors: ["SUNNY10 is already set aside for sunny@example.com. A code can belong to one creator."] });
  const pendingWord = await w.add({ email: "b@example.com", word: "SunnyVale" });
  assert.equal(pendingWord.ok, false, "their link word is set aside too");
  const collides = await w.add({ email: "b@example.com", word: "sunny" });
  assert.equal(collides.ok, false, "\"sunny\" would make SUNNY10 at its tenth post");
  assert.equal(w.waitlist.size, 1, "none of the refused ones was saved");

  // With no word typed, a taken default is skipped instead of refused: the next free one is used.
  const next = await w.add({ email: "c@example.com", tiktok: "@jules.again" });
  assert.equal(next.ok, true);
  assert.equal(next.ok && next.word, "julesagain");
});

test("the form: every problem is one plain sentence, and the rate cap is enforced", () => {
  const bad = parsePrebuiltForm({ email: "not-an-email", tiktok: "https://example.com/x", code: "no spaces", word: "ab", linkRate: "60", ultaRate: "-5", shopifyDiscountId: "abc" });
  assert.equal(bad.ok, false);
  if (bad.ok) return;
  assert.deepEqual(bad.errors, [
    "That email doesn't look right.",
    "That TikTok handle doesn't look right. Type it like @name, or paste their profile link.",
    "A code is 3 to 30 letters or numbers, with no spaces.",
    "Link word: At least 3 letters.",
    "The link and code rate can't be more than 50%.",
    "The Ulta receipt rate must be a percent between 0 and 50, like 35.",
    "That doesn't look like a Shopify discount ID. Paste it as gid://shopify/DiscountCodeNode/123… or leave it empty.",
  ]);
  assert.deepEqual(parsePrebuiltForm({}).ok ? [] : (parsePrebuiltForm({}) as { errors: string[] }).errors, ["Add their email. The Key is tied to it."]);
  assert.match((parsePrebuiltForm({ email: "a@example.com", code: "GLOW25", word: "glow" }) as { errors: string[] }).errors[0], /Pick a different link word\. With “glow”, one of their per-post codes would be GLOW25 too\./);
  assert.match((parsePrebuiltForm({ email: "a@example.com", shopifyDiscountId: "1234567890" }) as { errors: string[] }).errors[0], /only goes with a code they already use/);

  const ok = parsePrebuiltForm({ email: " A@Example.com ", code: " glow25 ", linkRate: "12.5%", ultaRate: "50", discount: "25% off first order", shopifyDiscountId: "1234567890", fromSimpleAffiliate: false });
  assert.equal(ok.ok, true);
  if (!ok.ok) return;
  assert.equal(ok.value.email, "a@example.com");
  assert.equal(ok.value.code, "GLOW25");
  assert.equal(ok.value.commissionRateBps, 1250);
  assert.equal(ok.value.ultaReceiptRateBps, 5000, "exactly the cap is allowed");
  assert.equal(ok.value.discountPercentBps, null, "a note that is not a plain percent stays a note");
  assert.equal(ok.value.shopifyDiscountId, "gid://shopify/DiscountCodeNode/1234567890");
  assert.equal(ok.value.fromSimpleAffiliate, false);
  assert.equal(ok.value.emailNow, true, "\"Email them now\" is on unless it is switched off");

  assert.match(CARRIED_CODE_HINT, /^Only enter a code that already works at checkout\./);
});

test("codes and words: one code whatever the case, and a word never shares a creator with a code it would collide with", () => {
  assert.deepEqual(normalizeCarriedCode(" sunny10 "), { ok: true, code: "SUNNY10" });
  assert.deepEqual(normalizeCarriedCode("SuNnY10"), normalizeCarriedCode("SUNNY10"));
  assert.equal(normalizeCarriedCode("a b").ok, false);
  assert.equal(normalizeCarriedCode("").ok, false);
  assert.equal(wordCollidesWithCode("glow", "GLOW25"), true);
  assert.equal(wordCollidesWithCode("GLOW", "glow25"), true);
  assert.equal(wordCollidesWithCode("glow", "GLOW"), false, "a code that IS the word is the normal case (MIRAGLOW ↔ miraglow)");
  assert.equal(wordCollidesWithCode("glo", "GLOW25"), false);
  assert.equal(perPostWordOf("JULES3"), "jules");
  assert.equal(perPostWordOf("MIRAGLOW"), null);
  assert.deepEqual(presetWordCandidates({ code: "GLOW25", tiktokHandle: "glow.girl", igHandle: null, name: null }).slice(0, 2), ["glowgirl", "glowx"], "\"glow\" is left out: post 25 would ask for GLOW25");
  assert.equal(presetWordCandidates({ code: "MIRAGLOW", tiktokHandle: "mira.g", igHandle: null, name: null })[0], "miraglow");
  assert.deepEqual(normalizeDiscountId("gid://shopify/DiscountCodeNode/1234567890"), { ok: true, id: "gid://shopify/DiscountCodeNode/1234567890" });
  assert.deepEqual(normalizeDiscountId(""), { ok: true, id: null });
  assert.equal(discountPercentBps("25"), 2500);
  assert.equal(discountPercentBps("10% off"), 1000);
  assert.equal(discountPercentBps("free shipping"), null);
  assert.equal(discountPercentBps("0%"), null, "a 0% code gives nothing; it is not a discount");
});

/* ------------------------------------------------------------------ sign-up */

test("sign-up: a pre-built member gets the pre-set code and link word, and the Shopify code-creation adapter is never called for it", async () => {
  const w = world();
  assert.equal((await w.add(SUNNY)).ok, true);
  const { member, preset } = w.signUp("sunny@example.com", "@sunny.vale");
  assert.ok(preset);
  const deps = w.claimDeps(member);
  const got = await claimPreset({ tiktokHandle: "sunny.vale" }, preset!, deps);

  assert.deepEqual(got, { word: "sunnyvale", code: "SUNNY10", carried: true });
  assert.equal(member.vanity, "sunnyvale");
  const link = w.links.find((l) => l.memberId === member.id)!;
  assert.equal(link.code, "SUNNY10", "their existing code is their main code");
  assert.equal(link.slug, "sunnyvale");
  assert.equal(link.carriedFrom, "simple_affiliate", "recorded as carried over");
  assert.equal(link.carriedDiscountId, "gid://shopify/DiscountCodeNode/1234567890", "with its Shopify discount ID, for reference");
  assert.equal(link.carriedPercentBps, 1000);
  assert.equal(link.shopifyDiscountId, null, "The Key holds no Shopify handle on it, so Disable and Rotate can never switch it off there");
  assert.deepEqual(w.shopifyCreated, [], "createDiscountCode was not called");
  assert.deepEqual(deps.notes, []);
  assert.equal(member.commissionRateBps, 3500, "their rate came with them");

  // A member with nothing pre-set still gets a code made the normal way, through the adapter.
  const plain = { id: "p", email: "p@example.com", handle: "@pat", vanity: null, commissionRateBps: null, ultaReceiptRateBps: null };
  w.members.push(plain);
  const made = await claimPreset({ tiktokHandle: "pat.pours" }, { code: null, word: "pat", carriedFrom: null, discountId: null, percentBps: null }, w.claimDeps(plain));
  assert.deepEqual(made, { word: "pat", code: "PAT", carried: false });
  assert.deepEqual(w.shopifyCreated, ["PAT"]);
});

test("the one place a code is created in Shopify skips carried-over codes, and only those", async () => {
  const calls: Array<{ code: string; percentOff: number }> = [];
  const shopify = { createDiscountCode: async (d: { code: string; percentOff: number }) => (calls.push({ code: d.code, percentOff: d.percentOff }), { ok: true, ref: `ref-${d.code}` }) };
  assert.equal(await shopifyCodeForNewLink({ code: "SUNNY10", expiresAt: null, carriedFrom: "simple_affiliate" }, shopify), null);
  assert.equal(await shopifyCodeForNewLink({ code: "OLDCODE", expiresAt: null, carriedFrom: "existing" }, shopify), null);
  assert.deepEqual(calls, []);
  assert.equal(await shopifyCodeForNewLink({ code: "PAT", expiresAt: null, carriedFrom: null }, shopify), "ref-PAT");
  assert.equal(await shopifyCodeForNewLink({ code: "PAT3", expiresAt: new Date("2027-01-05T00:00:00Z") }, shopify), "ref-PAT3");
  assert.deepEqual(calls, [{ code: "PAT", percentOff: KEY_CONFIG.shopperDiscountRate }, { code: "PAT3", percentOff: KEY_CONFIG.shopperDiscountRate }]);
  // What a later Shopify sync must ask before it creates anything.
  assert.equal(linkNeedsShopifyCode({ carriedFrom: "simple_affiliate" }), false);
  assert.equal(linkNeedsShopifyCode({ carriedFrom: null }), true);
  assert.equal(linkNeedsShopifyCode({}), true);
});

test("sign-up: the pre-set word and code are held for them, and a code someone else got first is never given twice", async () => {
  const w = world();
  assert.equal((await w.add({ email: "mira@example.com", code: "MIRAGLOW", tiktok: "@mira.g" })).ok, true);

  // While Mira has not signed up, nobody else can take her word (it would hand them her code).
  const other = { id: "o", email: "o@example.com", handle: "@other", vanity: null, commissionRateBps: null, ultaReceiptRateBps: null };
  w.members.push(other);
  assert.equal(await w.claimDeps(other).wordTaken("miraglow"), true);
  assert.equal(await w.claimDeps(other).wordTaken("MIRAGLOW".toLowerCase()), true);

  // If the code was taken anyway (a race), she gets her word with a fresh code, and the admin is told why.
  w.links.push({ memberId: other.id, slug: "x", code: "MIRAGLOW", carriedFrom: null, carriedDiscountId: null, carriedPercentBps: null, shopifyDiscountId: null, expiresAt: null });
  const { member, preset } = w.signUp("mira@example.com", "@mira.g");
  const deps = w.claimDeps(member);
  const got = await claimPreset({ tiktokHandle: "mira.g" }, preset!, deps);
  assert.equal(got?.carried, false);
  assert.notEqual(got?.code, "MIRAGLOW");
  assert.equal(w.links.filter((l) => l.code === "MIRAGLOW").length, 1, "one owner, always");
  assert.match(deps.notes[0], /MIRAGLOW was already someone else's code at sign-up, so it was not carried over/);
});

/* -------------------------------------------------------------------- rates */

test("rates: a member without their own rate earns 15% on link and code sales and 25% on Ulta receipts", () => {
  assert.equal(KEY_CONFIG.commissionRate, 0.15);
  assert.equal(KEY_CONFIG.ultaReceiptCommissionRate, 0.25);
  for (const m of [null, undefined, {}, { commissionRateBps: null, ultaReceiptRateBps: null }]) {
    assert.equal(memberRate(m, "shopify"), 0.15);
    assert.equal(memberRate(m, "adjustment"), 0.15);
    assert.equal(memberRate(m, "ulta_receipt"), 0.25);
    assert.equal(memberCommissionCents(6_100, "shopify", m), 915);
    assert.equal(memberCommissionCents(6_100, "ulta_receipt", m), 1_525);
  }
  assert.deepEqual(memberRates(null), { link: 0.15, ulta: 0.25, linkIsOwn: false, ultaIsOwn: false });
  assert.equal(ratesSummary(null), "15% link and code (standard) · 25% Ulta receipts (standard)");
});

test("rates: a member's own rate replaces the standard one for that kind of sale only", () => {
  const m = { commissionRateBps: 3500, ultaReceiptRateBps: null };
  assert.equal(memberRate(m, "shopify"), 0.35);
  assert.equal(memberRate(m, "ulta_receipt"), 0.25, "no own Ulta rate: the standard one");
  assert.equal(memberCommissionCents(6_100, "shopify", m), 2_135);
  assert.equal(memberCommissionCents(6_100, "ulta_receipt", m), 1_525);
  const u = { commissionRateBps: null, ultaReceiptRateBps: 3000 };
  assert.equal(memberCommissionCents(6_100, "shopify", u), 915);
  assert.equal(memberCommissionCents(6_100, "ulta_receipt", u), 1_830);
  assert.equal(memberRate({ commissionRateBps: 0 }, "shopify"), 0, "0% is a real rate, not \"unset\"");
  assert.deepEqual(memberRates(m), { link: 0.35, ulta: 0.25, linkIsOwn: true, ultaIsOwn: false });
  assert.equal(ratesSummary(m), "35% link and code · 25% Ulta receipts (standard)");
  assert.equal(rateLabel(0.35), "35%");
  assert.equal(rateLabel(0.125), "12.5%");
  assert.equal(rateInputValue(3500), "35");
  assert.equal(rateInputValue(1250), "12.5");
  assert.equal(rateInputValue(null), "");
});

test("rates: the cap is enforced when a rate is typed and again when it is used", () => {
  assert.equal(KEY_CONFIG.memberRates.maxRate, 0.5);
  assert.equal(MAX_MEMBER_RATE_BPS, 5000);
  assert.deepEqual(parseRatePercent("35"), { ok: true, bps: 3500 });
  assert.deepEqual(parseRatePercent(" 35 % "), { ok: true, bps: 3500 });
  assert.deepEqual(parseRatePercent("12.5"), { ok: true, bps: 1250 });
  assert.deepEqual(parseRatePercent("0"), { ok: true, bps: 0 });
  assert.deepEqual(parseRatePercent("50"), { ok: true, bps: 5000 });
  assert.deepEqual(parseRatePercent(""), { ok: true, bps: null });
  assert.deepEqual(parseRatePercent(null), { ok: true, bps: null });
  assert.deepEqual(parseRatePercent("50.01"), { ok: false, reason: "The rate can't be more than 50%." });
  assert.deepEqual(parseRatePercent("100"), { ok: false, reason: "The rate can't be more than 50%." });
  for (const bad of ["-5", "abc", "35.555", "1e2", "3 5"]) assert.equal(parseRatePercent(bad).ok, false, bad);
  // A stored rate above the cap (the cap was lowered later, or a bad write) is never paid above the cap.
  assert.equal(memberRate({ commissionRateBps: 9000 }, "shopify"), 0.5);
  // A stored value that is not a whole, non-negative number is ignored.
  assert.equal(memberRate({ commissionRateBps: -100 }, "shopify"), 0.15);
  assert.equal(memberRate({ commissionRateBps: 35.5 }, "shopify"), 0.15);
});

test("an order with a carried-over code credits its member at their own rate, under the normal rules (leak protection included)", () => {
  // The member's main link as sign-up recorded it: the code they already used, never expiring, carried over.
  const member = { id: "m-sunny", commissionRateBps: 3500, ultaReceiptRateBps: null };
  const links = [
    { memberId: "m-jules", code: "JULES", createdAt: new Date("2026-11-01T00:00:00Z"), expiresAt: null, disabledAt: null, carriedFrom: null },
    { memberId: member.id, code: "SUNNY10", createdAt: new Date("2026-12-01T00:00:00Z"), expiresAt: null, disabledAt: null, carriedFrom: "simple_affiliate" },
  ];
  const at = new Date("2026-12-10T18:00:00Z");
  // The shopper typed the code in lower case; the order is matched on the uppercased code.
  const order = { id: 9001, subtotal_price: "61.00", discount_codes: [{ code: "sunny10" }], referring_site: "https://www.tiktok.com/", landing_site: "/products/not-vanilla" };
  const sig = extractAttribution(order);
  assert.deepEqual(sig.codes, ["SUNNY10"]);
  const link = links.find((l) => sig.codes.includes(l.code));
  assert.equal(link?.memberId, "m-sunny", "the right member");
  assert.equal(codeEarnsCredit(link!, at), true, "a carried-over main code never expires on its own");

  // Code only, from a normal referrer, no spike: credited.
  assert.deepEqual(judgeAttribution({ hasLink: false, hasCode: true, referrer: sig.referrer, landingSite: sig.landingSite, codeOnlyUsesToday: 1, trailingCodeOnlyUses: 0 }), { credit: "credited", matchedBy: "code", reasons: [] });
  assert.equal(memberCommissionCents(6_100, "shopify", member), 2_135, "35% of $61.00, not 15%");
  assert.equal(commissionCents(6_100), 915, "what the standard rate would have paid");

  // The same code from a coupon site is held for review, like any other creator code.
  const coupon = judgeAttribution({ hasLink: false, hasCode: true, referrer: "https://www.knoji.com/site/laurelbathhouse", landingSite: "/", codeOnlyUsesToday: 1, trailingCodeOnlyUses: 0 });
  assert.equal(coupon.credit, "held");
  assert.deepEqual(coupon.reasons, [{ kind: "coupon_site", site: "knoji" }]);
  // And a spike in code-only uses is held too.
  assert.equal(judgeAttribution({ hasLink: false, hasCode: true, codeOnlyUsesToday: KEY_CONFIG.leakProtection.spikeMinDailyUses + 1, trailingCodeOnlyUses: 0 }).credit, "held");
  // Once the admin disables it in The Key, it earns nothing from that moment.
  assert.equal(codeEarnsCredit({ ...link!, disabledAt: new Date("2026-12-09T00:00:00Z") }, at), false);
});

test("refunds reverse at the rate the sale was credited at, even if the member's rate changed since", () => {
  // Credited at 35%: $61.00 net → $21.35.
  const sale = { netCents: 6_100, commissionCents: memberCommissionCents(6_100, "shopify", { commissionRateBps: 3500 }), bottles: 2 };
  assert.equal(sale.commissionCents, 2_135);
  // The member's rate is changed (or cleared) afterwards. The refund knows only what the sale earned.
  const full = refundReversal(sale, { refundedNetCents: 6_100, refundedBottles: 2 });
  assert.deepEqual(full, { netCents: -6_100, commissionCents: -2_135, bottles: -2 }, "a full refund takes back exactly what was credited");
  const half = refundReversal(sale, { refundedNetCents: 3_050, refundedBottles: 1 });
  assert.deepEqual(half, { netCents: -3_050, commissionCents: -1_068, bottles: -1 }, "half the sale: half of the 35%, not half of 15%");
  const rest = refundReversal(sale, { refundedNetCents: 3_050, refundedBottles: 1, alreadyReversed: half });
  assert.equal(half.commissionCents + rest.commissionCents, -2_135, "two partial refunds never take back more than was credited");
  // A sale credited at the standard rate reverses at the standard rate.
  const std = { netCents: 6_100, commissionCents: memberCommissionCents(6_100, "shopify", null), bottles: 2 };
  assert.deepEqual(refundReversal(std, { refundedNetCents: 6_100, refundedBottles: 2 }), { netCents: -6_100, commissionCents: -915, bottles: -2 });
});

/* ------------------------------------------------- the Simple Affiliate reminder */

test("Simple Affiliate reminder: stands until someone confirms, and the confirmation records who and when", () => {
  assert.equal(SIMPLE_AFFILIATE_REMINDER, "Moved from Simple Affiliate. Remove or pause them there so they are not paid twice.");
  assert.equal(SIMPLE_AFFILIATE_DONE_LABEL, "Done in Simple Affiliate");
  const open = { movedFrom: "simple_affiliate", movedConfirmedAt: null };
  assert.equal(movedState(open), "open");
  const now = new Date("2026-12-08T17:30:00Z");
  const patch = movedConfirmation(open, "david@example.com", now);
  assert.deepEqual(patch, { movedConfirmedBy: "david@example.com", movedConfirmedAt: now });
  const done = { ...open, ...patch! };
  assert.equal(movedState(done), "done");
  assert.equal(movedConfirmation(done, "someone.else@example.com", new Date("2026-12-09T00:00:00Z")), null, "the first confirmation stands");
  // Someone added by hand who was never in Simple Affiliate has nothing to confirm.
  assert.equal(movedState({ movedFrom: null }), "none");
  assert.equal(movedConfirmation({ movedFrom: null }, "david@example.com"), null);
  assert.equal(movedState(null), "none");
  assert.deepEqual(prebuiltTags(open), ["Added by you", "Moved from Simple Affiliate"]);
  assert.deepEqual(prebuiltTags({ movedFrom: null }), ["Added by you"]);
  assert.deepEqual(prebuiltTags(null), []);
});

/* ---------------------------------------------------------------- the email */

test("the email for a pre-built creator: one changed opening, the line that their code stays, and the link once", () => {
  const link = `${ORIGIN}/key/i/Zq3vN8sT1kLm0pXyAbCdEfGhIjKlMnOp`;
  const expiresAt = new Date("2026-12-13T20:43:00Z");
  const normal = buildApprovalEmail({ link, expiresAt, handle: "sunny.vale" });
  const m = buildApprovalEmail({ link, expiresAt, handle: "sunny.vale", prebuilt: { code: "SUNNY10", linkRate: 0.35, ultaRate: null } });

  assert.equal(m.subject, normal.subject, "same subject");
  for (const body of [m.text, visible(m.html)]) {
    assert.match(body, /You're approved\./i);
    assert.match(body, /You've been selling with us already\. We built your account so you can keep going, and earn more\./);
    assert.equal(/We looked at/.test(body), false, "the usual opening is replaced, not added to");
    assert.match(body, /Your code SUNNY10 still works\. Nothing changes for your audience\./);
    assert.match(body, /Get paid on every bottle you sell: 35% through your link, 25% on Ulta receipts\./);
    assert.equal(/15%/.test(body), false, "the standard link rate is not shown to someone on their own rate");
    assert.ok(body.indexOf("You've been selling") < body.indexOf("Your code SUNNY10"), "the opening, then the code line");
    assert.match(body.slice(body.indexOf("Your code SUNNY10")), /What your Key opens[\s\S]*Get paid on every bottle/i, "then the list");
  }
  assert.equal(count(m.text, link), 1, "the link once in the text");
  assert.equal(count(m.text, "http"), 2, "the Key link, and the terms link");
  assert.equal(count(m.html, link), 1, "the link once in the HTML");
  assert.equal(count(m.html, "href="), 2, "the button and \"Terms apply.\"");

  // Everything else is the normal email, word for word: only the opening changed and one line was added.
  const strip = (t: string) => t.replace("You've been selling with us already. We built your account so you can keep going, and earn more.", "<OPEN>").replace("We looked at @sunny.vale by hand, and we'd like you in the Creator Army.", "<OPEN>").replace("Your code SUNNY10 still works. Nothing changes for your audience.\n\n", "").replace("35% through your link", "15% through your link");
  assert.equal(strip(m.text), strip(normal.text));

  // Pre-built with no carried code and no own rate (someone who sold by link only): the opening changes, nothing else.
  const noCode = buildApprovalEmail({ link, expiresAt, prebuilt: { code: null, linkRate: null, ultaRate: null } });
  assert.match(noCode.text, /You've been selling with us already\./);
  assert.equal(/still works/.test(noCode.text), false);
  assert.match(noCode.text, /15% through your link, 25% on Ulta receipts\./);
  // The code in the email is cleaned like the handle is: nothing typed can inject markup.
  const odd = buildApprovalEmail({ link, expiresAt, prebuilt: { code: "su<b>nny" } });
  assert.match(odd.text, /Your code SUBNNY still works\./);
  assert.equal(odd.html.includes("<b>nny"), false);
  // A normal approval is untouched by any of this.
  assert.match(normal.text, /We looked at @sunny\.vale by hand, and we'd like you in the Creator Army\./);
  assert.equal(/still works|selling with us already/.test(normal.text), false);
});

/* --------------------------------------------------- what their audience gets */

test("creator screens say what the carried-over code really gives, and 10% only for a code The Key made", () => {
  assert.equal(shopperOfferLabel(null), "10% off");
  assert.equal(shopperOfferLabel({ carriedFrom: null, carriedPercentBps: null }), "10% off");
  assert.equal(shopperOfferLabel({ carriedFrom: "simple_affiliate", carriedPercentBps: 2500 }), "25% off");
  assert.equal(shopperOfferLabel({ carriedFrom: "existing", carriedPercentBps: null }), "the same discount as before");
});

/* ------------------------------------------------------------ the migration */

test("migration 0017 only adds (one key_ table, nullable key_ columns), is safe to run twice, and seeds nobody", () => {
  const dir = path.join(__dirname, "..", "drizzle");
  const sql = fs.readFileSync(path.join(dir, "0017_key_prebuilt_accounts.sql"), "utf8");
  const statements = sql
    .split("--> statement-breakpoint")
    .map((s) => s.replace(/^\s*--.*$/gm, "").trim())
    .filter(Boolean);
  assert.equal(statements.length, 8);
  for (const s of statements) {
    // "ON DELETE cascade / ON UPDATE no action" are foreign-key rules on the new table, not statements.
    assert.doesNotMatch(s.replace(/ON DELETE (cascade|set null) ON UPDATE no action/g, ""), /\b(DROP|DELETE|TRUNCATE|RENAME|ALTER COLUMN|UPDATE|INSERT)\b/, s);
    assert.ok(/^(CREATE TABLE IF NOT EXISTS "key_prebuilds"|CREATE (UNIQUE )?INDEX IF NOT EXISTS "key_prebuilds_[a-z_]+" ON "key_prebuilds"|ALTER TABLE "key_(members|links)" ADD COLUMN IF NOT EXISTS "[a-z_]+" (integer|text);?$)/.test(s), s);
  }
  // Every column added to an existing table is nullable with no default: existing rows are untouched.
  const added = statements.filter((s) => s.startsWith("ALTER TABLE"));
  assert.deepEqual(
    added.map((s) => /ALTER TABLE "(\w+)" ADD COLUMN IF NOT EXISTS "(\w+)"/.exec(s)!.slice(1, 3).join(".")),
    ["key_members.commission_rate_bps", "key_members.ulta_receipt_rate_bps", "key_links.carried_from", "key_links.carried_discount_id", "key_links.carried_percent_bps"],
  );
  for (const s of added) assert.doesNotMatch(s, /NOT NULL|DEFAULT/, s);
  // Only key_ tables are named anywhere.
  for (const t of sql.matchAll(/"public"\."(\w+)"|(?:TABLE(?: IF NOT EXISTS)?|ON) "(\w+)"/g)) assert.ok((t[1] ?? t[2]).startsWith("key_"), t[0]);
  // No person, email or code is seeded.
  assert.doesNotMatch(sql, /@|VALUES/i);

  const journal = JSON.parse(fs.readFileSync(path.join(dir, "meta", "_journal.json"), "utf8")) as { entries: Array<{ idx: number; tag: string; when: number }> };
  const at = journal.entries.findIndex((e) => e.tag === "0017_key_prebuilt_accounts");
  assert.ok(at > 0, "0017 is in the journal");
  assert.equal(journal.entries[at].idx, 17);
  assert.ok(journal.entries[at].when > 1796624000000, "runs after 0014");
  for (const e of journal.entries) if (e.tag !== "0017_key_prebuilt_accounts") assert.ok(e.when < journal.entries[at].when || e.idx > 17, `${e.tag} is ordered before 0017`);
});
