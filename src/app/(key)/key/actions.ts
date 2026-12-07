"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { KEY_CONFIG, type PayoutMethod } from "@/lib/key/config";
import { isWellFormedToken } from "@/lib/key/invites";
import { normalizePostUrl, validatePostUrl, validateVanity } from "@/lib/key/vanity";
import { getKeyUser, INVITE_COOKIE, requireKeyMember } from "@/lib/key/session";
import {
  addToWaitlist,
  claimInviteAndCreateMember,
  claimVanity,
  createMemberInvite,
  getMemberByClerkId,
  getOrCreateDraftPost,
  savePostUrl,
  updateMember,
} from "@/lib/key/service";

const s = (fd: FormData, k: string) => {
  const v = fd.get(k);
  const t = typeof v === "string" ? v.trim() : "";
  return t.length ? t : null;
};
const handle = (v: string | null) => (v ? v.replace(/^@/, "").replace(/^https?:\/\/[^/]+\//, "").replace(/\/.*$/, "").toLowerCase() : null);

/* ---------------------------------------------------------------- invite */

export async function acceptInviteAction(fd: FormData) {
  const token = s(fd, "token");
  if (!isWellFormedToken(token)) redirect("/key/apply");
  (await cookies()).set(INVITE_COOKIE, token, { httpOnly: true, sameSite: "lax", secure: true, maxAge: 7 * 86_400, path: "/" });
  const user = await getKeyUser();
  redirect(user ? "/key/onboarding" : "/key/sign-up?redirect_url=/key/onboarding");
}

export async function applyAction(fd: FormData) {
  const email = s(fd, "email")?.toLowerCase() ?? null;
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) redirect("/key/apply?err=email");
  await addToWaitlist({ name: s(fd, "name"), email, tiktokHandle: handle(s(fd, "tiktok")), igHandle: handle(s(fd, "instagram")), why: s(fd, "why") });
  redirect("/key/apply?done=1");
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
  return member;
}

export async function onboardHandlesAction(fd: FormData) {
  const member = await onboardingMember();
  const tiktok = handle(s(fd, "tiktok"));
  const ig = handle(s(fd, "instagram"));
  if (!tiktok && !ig) redirect("/key/onboarding?step=1&err=handle");
  await updateMember(member.id, { tiktokHandle: tiktok, igHandle: ig, onboardingStep: 2 });
  redirect("/key/onboarding?step=2");
}

export async function onboardScentAction(fd: FormData) {
  const member = await onboardingMember();
  const scent = s(fd, "scent");
  if (!scent || !(KEY_CONFIG.scents as readonly string[]).includes(scent)) redirect("/key/onboarding?step=2&err=scent");
  const shipTo = {
    name: s(fd, "shipName"),
    address1: s(fd, "address1"),
    address2: s(fd, "address2"),
    city: s(fd, "city"),
    province: s(fd, "province"),
    zip: s(fd, "zip"),
    country: s(fd, "country") ?? "US",
  };
  if (!shipTo.address1 || !shipTo.city || !shipTo.zip) redirect("/key/onboarding?step=2&err=address");
  await updateMember(member.id, { scentPick: scent, shipTo, onboardingStep: 3 });
  redirect("/key/onboarding?step=3");
}

export async function onboardVanityAction(fd: FormData) {
  const member = await onboardingMember();
  const check = validateVanity(s(fd, "word") ?? "");
  if (!check.ok) redirect(`/key/onboarding?step=3&err=${encodeURIComponent(check.reason)}`);
  const res = await claimVanity(member, check.word);
  if (!res.ok) redirect(`/key/onboarding?step=3&err=${encodeURIComponent(res.reason ?? "Try another word.")}`);
  redirect("/key/onboarding?step=3");
}

export async function finishOnboardingAction() {
  const member = await onboardingMember();
  if (!member.vanity) redirect("/key/onboarding?step=3");
  await updateMember(member.id, { status: "active", onboardingStep: 4 });
  (await cookies()).delete(INVITE_COOKIE);
  redirect("/key");
}

/* ---------------------------------------------------------------- submit */

export async function newPostLinkAction() {
  const { member } = await requireKeyMember();
  await getOrCreateDraftPost(member);
  revalidatePath("/key/submit");
}

export type PostFieldState = { ok: boolean; message: string; url: string | null; locked: boolean };

export async function savePostUrlAction(_prev: PostFieldState | null, fd: FormData): Promise<PostFieldState> {
  const { member } = await requireKeyMember();
  const postId = s(fd, "postId");
  const platform = s(fd, "platform") === "instagram" ? "instagram" : "tiktok";
  const intent = s(fd, "intent");
  if (!postId) return { ok: false, message: "Missing post.", url: null, locked: false };
  if (intent === "unlock") {
    const p = await savePostUrl(member.id, postId, platform, s(fd, "url"), false);
    return { ok: true, message: "Unlocked — edit and submit again.", url: (platform === "tiktok" ? p?.tiktokUrl : p?.igUrl) ?? null, locked: false };
  }
  const raw = s(fd, "url");
  if (!raw || !validatePostUrl(platform, raw)) return { ok: false, message: "That doesn't look like a post link.", url: raw, locked: false };
  const url = normalizePostUrl(raw);
  await savePostUrl(member.id, postId, platform, url, true);
  revalidatePath("/key/submit");
  return { ok: true, message: "Submitted.", url, locked: true };
}

/* ---------------------------------------------------------------- card */

export async function saveCardAction(fd: FormData) {
  const { member } = await requireKeyMember();
  const method = s(fd, "payoutMethod") as PayoutMethod | null;
  const okMethod = method && (KEY_CONFIG.payouts.methods as readonly string[]).includes(method) ? method : member.payoutMethod;
  await updateMember(member.id, {
    name: s(fd, "name") ?? member.name,
    tiktokHandle: handle(s(fd, "tiktok")) ?? member.tiktokHandle,
    igHandle: handle(s(fd, "instagram")) ?? member.igHandle,
    payoutMethod: okMethod,
    payoutHandle: okMethod === "store_credit" ? null : s(fd, "payoutHandle"),
  });
  revalidatePath("/key/card");
  redirect("/key/card?saved=1");
}

/* ---------------------------------------------------------------- share */

export async function createInviteAction() {
  const { member } = await requireKeyMember();
  const res = await createMemberInvite(member.id);
  revalidatePath("/key/share");
  redirect(res.ok ? "/key/share?new=1" : "/key/share?err=nokeys");
}
