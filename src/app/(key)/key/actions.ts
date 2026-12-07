"use server";

import { cookies } from "next/headers";
import { redirect, RedirectType } from "next/navigation";
import { revalidatePath } from "next/cache";
import { KEY_CONFIG, type PayoutMethod } from "@/lib/key/config";
import { isWellFormedToken } from "@/lib/key/invites";
import { parseHandleInput } from "@/lib/key/handles";
import { normalizePostUrl, validatePostUrl } from "@/lib/key/vanity";
import { getKeyUser, INVITE_COOKIE, requireKeyMember } from "@/lib/key/session";
import { loungeStorageKey, storage, type AdCheck, type ShipTo } from "@/lib/key/adapters";
import {
  addToWaitlist,
  claimInviteAndCreateMember,
  claimVanity,
  createMemberInvite,
  getDrop,
  getMemberByClerkId,
  getOrCreateDraftPost,
  requestGiftBox,
  savePostUrl,
  shipToComplete,
  updateMember,
} from "@/lib/key/service";
import { createMemberPost, createReply, reportPost, toggleReaction } from "@/lib/key/lounge-service";
import { assignPresetOrVanity } from "@/lib/key/prebuilt-service";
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
  (await cookies()).set(INVITE_COOKIE, token, { httpOnly: true, sameSite: "lax", secure: true, maxAge: 7 * 86_400, path: "/" });
  const user = await getKeyUser();
  redirect(user ? "/key/onboarding" : "/key/sign-up?redirect_url=/key/onboarding");
}

/** Waitlist: "Submit for approval". */
export async function applyAction(fd: FormData) {
  const email = s(fd, "email")?.toLowerCase() ?? null;
  // A pasted TikTok / Instagram profile link names its own platform and is cut down to the handle.
  const { handle: h, platform } = parseHandleInput(s(fd, "handle"), s(fd, "platform"));
  if (!h) redirect("/key/apply?err=handle");
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) redirect("/key/apply?err=email");
  const outcome = await addToWaitlist({ name: s(fd, "name"), email, tiktokHandle: platform === "tiktok" ? h : null, igHandle: platform === "instagram" ? h : null, why: s(fd, "why") });
  // Applying again with the same email is answered plainly, not silently dropped.
  redirect(outcome === "added" ? "/key/apply?done=1" : outcome === "updated" ? "/key/apply?done=again" : "/key/apply?done=approved");
}

/* ------------------------------------------------------------ onboarding */

async function onboardingMember() {
  const user = await getKeyUser();
  if (!user) redirect("/key/sign-in");
  let member = await getMemberByClerkId(user.userId);
  if (!member) {
    const token = (await cookies()).get(INVITE_COOKIE)?.value;
    if (!isWellFormedToken(token)) redirect("/key/apply?err=invite");
    const res = await claimInviteAndCreateMember({ token, clerkUserId: user.userId, email: user.email, name: user.name });
    if (!res.ok) redirect(`/key/apply?err=${res.reason}`);
    member = res.member;
  }
  if (member.status !== "onboarding") redirect("/key");
  return member;
}

/** Step 1 · Create Your Profile (TikTok + Instagram handles). */
export async function onboardHandlesAction(fd: FormData) {
  const member = await onboardingMember();
  const tiktok = handle(s(fd, "tiktok"));
  const ig = handle(s(fd, "instagram"));
  if (!tiktok && !ig) redirect("/key/onboarding?step=1&err=handle");
  await updateMember(member.id, { tiktokHandle: tiktok, igHandle: ig, name: s(fd, "name") ?? member.name, onboardingStep: Math.max(member.onboardingStep, 2) });
  redirect("/key/onboarding?step=2");
}

/** Step 2 · Your gift box ("Send me the box" / "Skip for now"). */
export async function onboardGiftBoxAction(fd: FormData) {
  const member = await onboardingMember();
  const wantsBox = s(fd, "box") === "yes";
  if (wantsBox) {
    const shipTo = shipToFrom(fd);
    if (!shipToComplete(shipTo)) redirect("/key/onboarding?step=2&err=address");
    await updateMember(member.id, { shipTo });
    const res = await requestGiftBox(member, shipTo, "onboarding");
    if (!res.ok) redirect("/key/onboarding?step=2&err=address");
  }
  const fresh = (await getMemberByClerkId(member.clerkUserId!)) ?? member;
  const word = await assignPresetOrVanity(fresh); // a pre-built member gets the code they already use; everyone else the usual pick
  await updateMember(member.id, { onboardingStep: 3 });
  redirect(word ? "/key/onboarding?step=3" : "/key/onboarding?step=3&err=word");
}

/** Step 3 (optional): swap the auto-picked word before entering. */
export async function changeWordAction(fd: FormData) {
  const member = await onboardingMember();
  const res = await claimVanity(member, s(fd, "word") ?? "");
  redirect(res.ok ? "/key/onboarding?step=3" : `/key/onboarding?step=3&change=1&err=${encodeURIComponent(res.reason ?? "Try another word.")}`);
}

export async function finishOnboardingAction() {
  const member = await onboardingMember();
  if (!member.vanity) redirect("/key/onboarding?step=3&err=word");
  await updateMember(member.id, { status: "active", onboardingStep: 4 });
  (await cookies()).delete(INVITE_COOKIE);
  redirect("/key");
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
    await updateMember(member.id, { payoutMethod: okMethod, payoutHandle: okMethod === "store_credit" ? member.payoutHandle : dest ?? member.payoutHandle });
  } else if (section === "handles") {
    const tiktok = handle(s(fd, "tiktok"));
    const ig = handle(s(fd, "instagram"));
    if (!tiktok && !ig) redirect("/key/card?err=handle");
    await updateMember(member.id, { tiktokHandle: tiktok, igHandle: ig });
  } else if (section === "ship") {
    const shipTo = shipToFrom(fd);
    if (!shipToComplete(shipTo)) redirect("/key/card?err=address");
    const scent = s(fd, "scent");
    await updateMember(member.id, { shipTo, scentPick: scent && KEY_CONFIG.scents.some((x) => x.name === scent) ? scent : member.scentPick });
  }
  revalidatePath("/key/card");
  redirect("/key/card?saved=1");
}

/** Skipped the gift box at onboarding? Ask for it later from My Card. */
export async function requestGiftBoxAction() {
  const { member } = await requireKeyMember();
  const shipTo = (member.shipTo ?? null) as ShipTo | null;
  if (!shipToComplete(shipTo)) redirect("/key/card?err=boxaddress#ship");
  await requestGiftBox(member, shipTo, "card");
  revalidatePath("/key/card");
  redirect("/key/card?saved=box");
}

/* ---------------------------------------------------------------- share */

export async function createInviteAction() {
  const { member } = await requireKeyMember();
  const res = await createMemberInvite(member.id);
  revalidatePath("/key/share");
  redirect(res.ok ? "/key/share?new=1" : "/key/share?err=nokeys");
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
    const stored = await storage().put(loungeStorageKey(member.vanity ?? "member", file.name.split(".").pop() ?? "jpg"), file, file.type);
    imageUrl = stored.url;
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
