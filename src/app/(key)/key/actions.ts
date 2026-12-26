"use server";

import { cookies, headers } from "next/headers";
import { redirect, RedirectType } from "next/navigation";
import { revalidatePath } from "next/cache";
import { KEY_CONFIG, type PayoutMethod } from "@/lib/key/config";
import { isWellFormedToken, needsRequest } from "@/lib/key/invites";
import { requestKeyFromInvite } from "@/lib/key/invite-request-service";
import { parseHandleInput } from "@/lib/key/handles";
import { normalizePostUrl, validatePostUrl } from "@/lib/key/vanity";
import { appOrigin, getKeyUser, getMemberForUser, INVITE_COOKIE, requireKeyMember } from "@/lib/key/session";
import { applyStorageKey, loungeStorageKey, recipientFor, safePut, UPLOAD_FAILED, type AdCheck, type ShipTo } from "@/lib/key/adapters";
import { adSource, checkProofs, cleanPostUrl, cleanProofUrl, growTogetherTicked, hasHardProof } from "@/lib/key/filter";
import { submitApplication } from "@/lib/key/filter-service";
import { alertNewApplication } from "@/lib/key/apply-alert-service";
import { clientIp, formSecret, hashFor, HONEYPOT_FIELD, LEAD_COOKIE, leadTicket, STAMP_FIELD, TURNSTILE_FIELD } from "@/lib/key/spam";
import { logApply, screenApplication } from "@/lib/key/spam-service";
import {
  claimVanity,
  createMemberInvite,
  getDrop,
  getInviteByToken,
  getOrCreateDraftPost,
  claimVipBox,
  requestScent,
  savePostUrl,
  shipToComplete,
  updateMember,
  updateWaitingShipTo,
} from "@/lib/key/service";
import { createMemberPost, createReply, reportPost, toggleReaction } from "@/lib/key/lounge-service";
import { claimKeyWithLink, completeOnboarding, ensureMemberLink } from "@/lib/key/onboarding-service";
import { encodeShipDraft, SHIP_DRAFT_COOKIE, SHIP_DRAFT_MAX_AGE } from "@/lib/key/onboarding";
import { ONBOARDING_STEP, onboardingHasScent, SCENT_FLOW_DONE_STEP } from "@/lib/key/path";
import { loungeHref } from "@/lib/key/lounge";

const s = (fd: FormData, k: string) => {
  const v = fd.get(k);
  const t = typeof v === "string" ? v.trim() : "";
  return t.length ? t.slice(0, 2_000) : null;
};
const handle = (v: string | null) =>
  v
    ? v
        .replace(/^https?:\/\/[^/]+\//, "")
        .replace(/^@/, "")
        .replace(/[/?#].*$/, "")
        .toLowerCase()
        .replace(/[^a-z0-9._]/g, "")
        .slice(0, 40) || null
    : null;

function shipToFrom(fd: FormData): ShipTo {
  return {
    name: s(fd, "shipName"),
    address1: s(fd, "address1"),
    address2: s(fd, "address2"),
    city: s(fd, "city"),
    province: s(fd, "province"),
    zip: s(fd, "zip"),
    country: s(fd, "country") ?? "US",
  };
}

/* ---------------------------------------------------------------- invite */

export async function acceptInviteAction(fd: FormData) {
  const token = s(fd, "token");
  if (!isWellFormedToken(token)) redirect("/key/apply");
  // A member's Key asks David first (Dec 9 2026): back to its page, where the button is "Request my Key".
  if (needsRequest(await getInviteByToken(token).catch(() => null))) redirect(`/key/i/${token}`);
  (await cookies()).set(INVITE_COOKIE, token, { httpOnly: true, sameSite: "lax", secure: true, maxAge: 7 * 86_400, path: "/" });
  const user = await getKeyUser();
  redirect(user ? "/key/onboarding" : "/key/sign-up?redirect_url=/key/onboarding");
}

/**
 * A member's Key → "Request my Key" (David, Dec 9 2026): handle + email, no proofs. Uses the Key,
 * puts them in line tied to the member who sent it, emails David the usual new-application alert
 * ("Invited by @member"), then the "You're in line" screen.
 */
export async function requestKeyAction(fd: FormData) {
  const token = s(fd, "token");
  if (!isWellFormedToken(token)) redirect("/key/apply");
  const back = (err: string): never => redirect(`/key/i/${token}?err=${err}`);
  const email = s(fd, "email")?.toLowerCase() ?? null;
  const { handle: h, platform } = parseHandleInput(s(fd, "handle"), s(fd, "platform"));
  if (!h) back("handle");
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) back("email");
  const out = await requestKeyFromInvite({ token, email: email!, name: s(fd, "name"), tiktokHandle: platform === "tiktok" ? h : null, igHandle: platform === "instagram" ? h : null });
  if (out.kind === "invalid") redirect(`/key/i/${token}`); // the page explains (used, expired…)
  if (out.kind !== "added") redirect(out.kind === "joined" ? "/key/apply?done=joined" : "/key/apply?done=requestedAlready");
  if (out.fresh) alertNewApplication("added", { name: s(fd, "name"), email: email!, handle: h!, platform, proofCount: 0, proofUrl: null, origin: await appOrigin(), invitedBy: out.inviterHandle });
  redirect("/key/apply?done=requested");
}

/** A screenshot from the apply form: an image under the upload cap, or nothing. "bad" = sent but not usable. */
function proofFile(fd: FormData, key: string): File | null | "bad" {
  const f = fd.get(key);
  if (!(f instanceof File) || f.size === 0) return null;
  return f.size <= KEY_CONFIG.receipts.maxUploadBytes && f.type.startsWith("image/") ? f : "bad";
}

/**
 * Waitlist: "Submit for approval". The "grow together" box and the three
 * proofs are checked here on the server (the browser checks are a courtesy).
 * All three skipped → the trial screen; anything given → in line for David.
 */
export async function applyAction(fd: FormData) {
  // Bot checks (spam.ts). The honeypot first: any value = a bot. It is told it is in line; nothing is stored.
  const ip = clientIp(await headers());
  const honeypot = s(fd, HONEYPOT_FIELD);
  if (honeypot) {
    await logApply({ ipHash: hashFor("ip", ip, formSecret()), emailHash: null, outcome: "honeypot", waitlistId: null, reasons: ["honeypot"] });
    redirect("/key/apply?done=1");
  }
  const email = s(fd, "email")?.toLowerCase() ?? null;
  // A pasted TikTok / Instagram profile link names its own platform and is cut down to the handle.
  const { handle: h, platform } = parseHandleInput(s(fd, "handle"), s(fd, "platform"));
  if (!h) redirect("/key/apply?err=handle");
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) redirect("/key/apply?err=email");
  if (!growTogetherTicked(fd.get("grow"))) redirect("/key/apply?err=agree");

  // Dec 26 2026: a link to one fragrance post is required.
  const fragranceUrl = cleanPostUrl(s(fd, "fragranceUrl"));
  if (!fragranceUrl) redirect("/key/apply?err=fragrance");

  const rawUrl = s(fd, "saleUrl");
  const saleUrl = cleanProofUrl(rawUrl);
  if (rawUrl && !saleUrl) redirect("/key/apply?err=proof_saleUrl");
  const saleFile = proofFile(fd, "saleShot");
  const statsFile = proofFile(fd, "statsShot");
  if (saleFile === "bad" || statsFile === "bad") redirect("/key/apply?err=upload");
  const rawLast = fd.get("lastSale");
  const lastSale = typeof rawLast === "string" && rawLast.trim() ? rawLast.trim() : null;
  const skips = { skipSale: s(fd, "skipSale") === "1", skipLastSale: s(fd, "skipLastSale") === "1", skipStats: s(fd, "skipStats") === "1" };
  // Check before storing anything, so a sent-back form leaves no stray files.
  const check = checkProofs({ saleUrl, saleShot: saleFile ? "pending" : null, lastSale, statsShot: statsFile ? "pending" : null, ...skips });
  if (!check.ok) redirect(`/key/apply?err=proof_${check.missing}`);
  // Dec 25 2026: at least one real proof (a past sale or the 30-day stats), or it is sent back.
  if (KEY_CONFIG.apply.proofs.requireOne && !hasHardProof(check.given)) redirect("/key/apply?err=proof_none");
  // The other checks: fill time, rate per IP / email, random-looking handle or email, Turnstile (when on).
  // Suspicious = held for the Back Room: stored, but no code, no email, no alert, and the same "You're in line".
  const screen = await screenApplication({ honeypot: null, stamp: s(fd, STAMP_FIELD), turnstileToken: typeof fd.get(TURNSTILE_FIELD) === "string" ? (fd.get(TURNSTILE_FIELD) as string).trim() || null : null, ip, handle: h, email, proofCount: check.count });
  // A screenshot that can't be stored never stops the application (it crashed the form on Dec 11-12 2026): it is saved as "didn't upload".
  const store = async (f: File | null) => (f ? ((await safePut(applyStorageKey(h, f.name.split(".").pop() ?? "jpg"), f, f.type)) ?? UPLOAD_FAILED) : null);
  const [saleShot, statsShot] = await Promise.all([store(saleFile as File | null), store(statsFile as File | null)]);

  const origin = await appOrigin();
  const outcome = await submitApplication(
    { email, name: s(fd, "name"), tiktokHandle: platform === "tiktok" ? h : null, igHandle: platform === "instagram" ? h : null, source: adSource({ source: s(fd, "utm_source"), medium: s(fd, "utm_medium"), ad: s(fd, "utm_content") }), fragranceUrl, proofs: { saleUrl, saleShot, lastSale, statsShot, count: check.count } },
    { origin, hold: screen.verdict.kind === "suspect" ? screen.verdict.reasons : undefined },
  );
  await logApply({ ipHash: screen.ipHash, emailHash: screen.emailHash, outcome: outcome.kind, waitlistId: outcome.kind === "held" ? outcome.waitlistId : null, reasons: screen.verdict.reasons });
  // The "in line" screen counts an application for the Meta ad only when this ticket is real (accepted, not held).
  const ticket = leadTicket(formSecret(), outcome.kind === "added");
  if (ticket && (outcome.kind === "added" || outcome.kind === "held")) {
    (await cookies()).set(LEAD_COOKIE, ticket, { path: "/key/apply", maxAge: 600, sameSite: "lax", secure: true, httpOnly: false });
  }
  if (outcome.kind === "held") redirect("/key/apply?done=1"); // never tell a bot it was caught
  // A brand-new application emails David in the background (after the reply); repeats send nothing. Never changes the redirect.
  alertNewApplication(outcome.kind, { name: s(fd, "name"), email, handle: h, platform, proofCount: check.count, proofUrl: saleUrl, origin });
  if (outcome.kind === "trial") redirect(`/key/apply?done=trial&t=${encodeURIComponent(outcome.token)}`);
  // Applying again with the same email is answered plainly, not silently dropped.
  // An email that already has a trial: the neutral screen (their code and link are in their inbox, never on this page).
  // An approved email: their Key was re-sent (or they already joined and are pointed to sign in). Same neutral words either way.
  const done = { added: "1", updated: "again", already: "already", joined: "joined", approved: "approved" }[outcome.kind];
  redirect(`/key/apply?done=${done}`);
}

/* ------------------------------------------------------------ onboarding */

async function onboardingMember() {
  const user = await getKeyUser();
  if (!user) redirect("/key/sign-in");
  let member = await getMemberForUser(user);
  if (!member) {
    const token = (await cookies()).get(INVITE_COOKIE)?.value;
    if (!isWellFormedToken(token)) redirect("/key/apply?err=invite");
    // Link first: claiming the Key also makes the word, link and code when we already know a handle.
    const res = await claimKeyWithLink({ token, clerkUserId: user.userId, email: user.email, name: user.name });
    if (!res.ok && res.reason === "request") redirect(`/key/i/${token}`); // a member's Key: request it first
    if (!res.ok) redirect(`/key/apply?err=${res.reason}`);
    member = res.member;
  }
  if (member.status !== "onboarding") redirect("/key");
  return member;
}

/** Onboarding is done: straight into Home (there is no "Your path" step; Home shows the path). */
async function finishOnboarding(member: { id: string }): Promise<never> {
  // Guarded: a member paused while still in onboarding (their clock runs from the claim) stays paused.
  await completeOnboarding(member.id, SCENT_FLOW_DONE_STEP);
  const jar = await cookies();
  jar.delete(INVITE_COOKIE);
  jar.delete(SHIP_DRAFT_COOKIE);
  redirect("/key");
}

/** The scent + address form came back (no scent, or not a full address): keep what they typed for a few minutes. */
async function keepShipDraft(memberId: string, scent: string | null, ship: ShipTo) {
  (await cookies()).set(SHIP_DRAFT_COOKIE, encodeShipDraft({ memberId, scent, ship }), { httpOnly: true, sameSite: "lax", secure: true, maxAge: SHIP_DRAFT_MAX_AGE, path: "/key" });
}

/** Step 1 · Create Your Profile (TikTok + Instagram handles). Share Key invitees only. Their word is made from the handle right away. */
export async function onboardHandlesAction(fd: FormData) {
  const member = await onboardingMember();
  const tiktok = handle(s(fd, "tiktok"));
  const ig = handle(s(fd, "instagram"));
  if (!tiktok && !ig) redirect("/key/onboarding?step=1&err=handle");
  const patch = { tiktokHandle: tiktok, igHandle: ig, name: s(fd, "name") ?? member.name, onboardingStep: Math.max(member.onboardingStep, ONBOARDING_STEP.link) };
  await updateMember(member.id, patch);
  const linked = await ensureMemberLink({ ...member, ...patch });
  redirect(linked.vanity ? "/key/onboarding?step=2" : "/key/onboarding?step=2&err=word");
}

/** Step 2 (optional): swap the auto-picked word before entering. */
export async function changeWordAction(fd: FormData) {
  const member = await onboardingMember();
  const res = await claimVanity(member, s(fd, "word") ?? "");
  redirect(res.ok ? "/key/onboarding?step=2" : `/key/onboarding?step=2&change=1&err=${encodeURIComponent(res.reason ?? "Try another word.")}`);
}

/**
 * Step 2 · Here's your link and code. A trial member (no free scent until their
 * first sale) goes straight into Home; everyone else on to the optional scent step.
 */
export async function onboardCodeAction() {
  const member = await onboardingMember();
  if (!member.vanity) redirect("/key/onboarding?step=2&err=word");
  if (!onboardingHasScent(member)) await finishOnboarding(member);
  await updateMember(member.id, { onboardingStep: Math.max(member.onboardingStep, ONBOARDING_STEP.scent) });
  redirect("/key/onboarding?step=3");
}

/**
 * Step 3 · Pick your scent (optional). One of this month's scents plus a
 * ship-to address puts a request on the "Scents to send" list, then Home.
 * "Skip for now" (skip=1) makes nothing and goes to Home; they can pick later
 * from My Card. Sent back for a missing scent or address: what they typed is
 * kept (ship draft cookie) and shown again. Once picked, the step only shows
 * the pick and Continue (skip=1): switching goes through Laurel Bath House.
 */
export async function onboardScentAction(fd: FormData) {
  const member = await onboardingMember();
  if (!member.vanity) redirect("/key/onboarding?step=2&err=word");
  if (s(fd, "skip") !== "1" && onboardingHasScent(member)) {
    const scent = s(fd, "scent");
    const shipTo = shipToFrom(fd);
    const back = async (err: string): Promise<never> => {
      await keepShipDraft(member.id, scent, shipTo);
      redirect(`/key/onboarding?step=3&err=${err}`);
    };
    if (!scent) await back("scent");
    if (!shipToComplete(shipTo)) await back("address");
    await updateMember(member.id, { shipTo });
    // Already picked (they came Back): the pick stands. A different scent is refused on the server.
    const res = await requestScent(member, scent, shipTo, "onboarding");
    if (!res.ok) await back(res.reason);
  }
  await finishOnboarding(member);
}

/** Kept for a screen still open from before the link-first change: same as finishing. */
export async function finishOnboardingAction() {
  const member = await onboardingMember();
  if (!member.vanity) redirect("/key/onboarding?step=2&err=word");
  await finishOnboarding(member);
}

/* ---------------------------------------------------------------- submit */

export async function newPostLinkAction() {
  const { member } = await requireKeyMember();
  await getOrCreateDraftPost(member);
  revalidatePath("/key/submit");
  redirect("/key/submit");
}

export type PostFieldState = { ok: boolean; message: string; url: string | null; locked: boolean; ad: "found" | "missing" | "manual" | null };

export async function savePostUrlAction(_prev: PostFieldState | null, fd: FormData): Promise<PostFieldState> {
  const { member } = await requireKeyMember();
  const postId = s(fd, "postId");
  const platform = s(fd, "platform") === "instagram" ? "instagram" : "tiktok";
  const intent = s(fd, "intent");
  if (!postId) return { ok: false, message: "Missing post.", url: null, locked: false, ad: null };
  if (intent === "unlock") {
    const p = await savePostUrl(member.id, postId, platform, s(fd, "url"), false);
    revalidatePath("/key/submit");
    return { ok: true, message: "", url: (platform === "tiktok" ? p?.tiktokUrl : p?.igUrl) ?? null, locked: false, ad: null };
  }
  const raw = s(fd, "url");
  if (!raw || !validatePostUrl(platform, raw)) return { ok: false, message: "That doesn't look like a post link.", url: raw, locked: false, ad: null };
  const url = normalizePostUrl(raw);
  const post = await savePostUrl(member.id, postId, platform, url, true);
  revalidatePath("/key/submit");
  const check = ((post?.adCheck ?? {}) as Record<string, AdCheck>)[platform];
  return { ok: true, message: "Submitted.", url, locked: true, ad: check?.status ?? null };
}

/* ---------------------------------------------------------------- card */

export async function saveCardAction(fd: FormData) {
  const { member } = await requireKeyMember();
  const section = s(fd, "section");
  if (section === "pay") {
    const method = s(fd, "payoutMethod") as PayoutMethod | null;
    const okMethod = method && (KEY_CONFIG.payouts.methods as readonly string[]).includes(method) ? method : (member.payoutMethod as PayoutMethod);
    const dest = s(fd, "payoutHandle");
    if (okMethod === "paypal" && dest && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(dest)) redirect("/key/card?err=paypal");
    // Venmo pays to a US phone or a Venmo @handle: refuse anything the payout would bounce (e.g. the old PayPal email left in the box).
    if (okMethod === "venmo" && dest && !recipientFor("venmo", dest).ok) redirect("/key/card?err=venmo");
    await updateMember(member.id, { payoutMethod: okMethod, payoutHandle: okMethod === "store_credit" ? member.payoutHandle : dest ?? member.payoutHandle });
  } else if (section === "handles") {
    const tiktok = handle(s(fd, "tiktok"));
    const ig = handle(s(fd, "instagram"));
    if (!tiktok && !ig) redirect("/key/card?err=handle");
    await updateMember(member.id, { tiktokHandle: tiktok, igHandle: ig });
  } else if (section === "ship") {
    const shipTo = shipToFrom(fd);
    if (!shipToComplete(shipTo)) {
      await keepShipDraft(member.id, null, shipTo);
      redirect("/key/card?err=address");
    }
    await updateMember(member.id, { shipTo });
    // Anything still waiting to ship (their scent, their VIP box) goes to the new address.
    await updateWaitingShipTo(member.id, shipTo);
    (await cookies()).delete(SHIP_DRAFT_COOKIE);
  }
  revalidatePath("/key/card");
  redirect("/key/card?saved=1");
}

/**
 * Skipped "Pick your scent" at onboarding? Pick it later from My Card. One scent per
 * creator, new people only, and no changing it here once picked: both are checked on
 * the server inside requestScent (a stale screen cannot get around them).
 */
export async function pickScentAction(fd: FormData) {
  const { member } = await requireKeyMember();
  const shipTo = shipToFrom(fd);
  const scent = s(fd, "scent");
  // Sent back for a missing scent or address: what they typed comes back filled in (ship draft cookie).
  const back = async (err: string): Promise<never> => {
    if (err === "scent" || err === "scentaddress") await keepShipDraft(member.id, scent, shipTo);
    redirect(`/key/card?err=${err}#c-scent`);
  };
  if (!scent) await back("scent");
  if (!shipToComplete(shipTo)) await back("scentaddress");
  const res = await requestScent(member, scent, shipTo, "card");
  // Not offered: a trial member is told the scent unlocks with their first sale (not "for new members").
  if (!res.ok) await back(res.reason === "scent" ? "scent" : res.reason === "picked" ? "scentpicked" : res.reason === "not_offered" ? (member.vip === false ? "scentvip" : "scentnew") : "scentaddress");
  await updateMember(member.id, { shipTo });
  (await cookies()).delete(SHIP_DRAFT_COOKIE);
  revalidatePath("/key/card");
  revalidatePath("/key");
  redirect("/key/card?saved=scent");
}

/**
 * "Claim your VIP box" (Home → /key/path, or My Card). The address is
 * confirmed here; the unlock count and the one-box rule are checked on the
 * server inside claimVipBox, so a stale or edited screen cannot open it early
 * and a double tap cannot ask twice.
 */
export async function claimVipBoxAction(fd: FormData) {
  const { member } = await requireKeyMember();
  const back = s(fd, "back") === "card" ? "card" : "path";
  const to = (q: string) => redirect(back === "card" ? `/key/card?${q}#c-box` : `/key/path?${q}#p-box`);
  const typed = shipToFrom(fd);
  const shipTo = shipToComplete(typed) ? typed : ((member.shipTo ?? null) as ShipTo | null);
  const res = await claimVipBox(member, shipTo, back);
  if (!res.ok) to(res.reason === "locked" ? "err=boxlocked" : "err=boxaddress");
  if (shipToComplete(typed)) await updateMember(member.id, { shipTo: typed });
  revalidatePath("/key/card");
  revalidatePath("/key/path");
  revalidatePath("/key");
  to("saved=box");
}

/* ---------------------------------------------------------------- share */

export async function createInviteAction() {
  const { member } = await requireKeyMember();
  // Paused: refused on the server too (createMemberInvite checks the status in the same guarded update).
  const res = member.status === "paused" ? ({ ok: false, code: "paused" } as const) : await createMemberInvite(member.id);
  revalidatePath("/key/share");
  redirect(res.ok ? "/key/share?new=1" : `/key/share?err=${res.code}`);
}

/* --------------------------------------------------------------- lounge */

/**
 * The view of the thread a Lounge form was sent from (topic chip, pages
 * loaded, the "new" line). Only its three known fields are read, and
 * loungeHref() checks each one again, so nothing else can ride along.
 */
function loungeView(fd: FormData) {
  const raw = s(fd, "view") ?? "";
  const q = new URLSearchParams(raw.includes("?") ? raw.slice(raw.indexOf("?") + 1) : "");
  return { topic: q.get("topic"), n: q.get("n"), since: q.get("since") };
}

/** Lounge forms land back on the thread without stacking up Back-button stops (one per message would be a lot). */
const toLounge = (href: string): never => redirect(href, RedirectType.replace);

export type LoungeSendState = { ok: boolean; error?: string; held?: boolean; n: number };

/**
 * Send a message from the Lounge composer. On success the thread is refreshed
 * in place (no redirect), so the composer keeps the cursor and the phone
 * keyboard stays up; the result goes back to the composer instead of the URL.
 */
export async function sendLoungeAction(prev: LoungeSendState | null, fd: FormData): Promise<LoungeSendState> {
  const { member } = await requireKeyMember();
  const view = loungeView(fd);
  const n = (prev?.n ?? 0) + 1;
  let imageUrl: string | null = null;
  const file = fd.get("photo");
  if (file instanceof File && file.size > 0) {
    if (file.size > KEY_CONFIG.receipts.maxUploadBytes || !file.type.startsWith("image/")) return { ok: false, error: "That photo is too big or not an image.", n };
    imageUrl = await safePut(loungeStorageKey(member.vanity ?? "member", file.name.split(".").pop() ?? "jpg"), file, file.type);
    if (!imageUrl) return { ok: false, error: "That photo didn't upload. Try again, or send it without the photo.", n };
  }
  const dropId = s(fd, "dropId");
  const drop = dropId ? await getDrop(dropId) : null;
  const topic = s(fd, "topic");
  const res = await createMemberPost({ member, body: s(fd, "body"), topic, imageUrl, dropId: drop?.id ?? null });
  if (!res.ok) return { ok: false, error: res.reason ?? "That did not send. Try again.", n };
  revalidatePath("/key/lounge");
  // Sent from a topic chip without that tag: it would not show there, so land on All.
  if (view.topic && view.topic !== topic) toLounge(loungeHref({ n: view.n }, res.held ? { held: "1" } : {}));
  return { ok: true, held: res.held, n };
}

/**
 * Reply, react: on success the thread is refreshed in place (no redirect), so
 * the reader stays exactly where they were and the "new" line stays put.
 */
export async function replyLoungeAction(fd: FormData) {
  const { member } = await requireKeyMember();
  const res = await createReply({ postId: s(fd, "postId") ?? "", member, body: s(fd, "body") });
  revalidatePath("/key/lounge");
  if (!res.ok) toLounge(loungeHref(loungeView(fd), { err: res.reason ?? "reply" }));
}

export async function reactLoungeAction(fd: FormData) {
  const { member } = await requireKeyMember();
  const postId = s(fd, "postId");
  if (postId) await toggleReaction(postId, member.id);
  revalidatePath("/key/lounge");
}

export async function reportLoungeAction(fd: FormData) {
  const { member } = await requireKeyMember();
  const postId = s(fd, "postId");
  if (postId) await reportPost(postId, member, s(fd, "reason"));
  revalidatePath("/key/lounge");
  toLounge(loungeHref(loungeView(fd), { reported: "1" }));
}
