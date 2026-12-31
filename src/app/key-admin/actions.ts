"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { requireTeamMember } from "@/lib/auth";
import { appOrigin } from "@/lib/key/session";
import { KEY_CONFIG } from "@/lib/key/config";
import { parseQuarter } from "@/lib/key/bonus";
import { endOfKeyDay, pacificTime } from "@/lib/key/time";
import { changeScentRequest, closeDrop, createGiftBoxDraft, disableCode, getDrop, grantKeys, insertDrop, inviteFromWaitlist, markGiftBoxSent, reviewPost, rotateCode, saveMonthScents } from "@/lib/key/service";
import { changeMemberWord } from "@/lib/key/change-word-service";
import { setMemberPayoutByTeam } from "@/lib/key/payout-choice-service";
import { approvePayAllAndRemind } from "@/lib/key/payout-hold-service";
import { changeMemberStatus, setVip, trialFromWaitlist } from "@/lib/key/filter-service";
import { notNowMessage } from "@/lib/key/filter";
import { fixApplicantEmail, fixEmailMessage } from "@/lib/key/fix-email-service";
import { approveFromTrial, trialApproveMessage } from "@/lib/key/trial-approve-service";
import { archiveSpam, markSpamMessage, markTrialSpam, spamToTrial, spamToWaitlist } from "@/lib/key/spam-service";
import { approveReceipt, rejectReceipt, reviewHeldSale, sendMiniClaim, setMiniStatus } from "@/lib/key/sales-service";
import { markVideoPaidByHand, undoPaidByHand } from "@/lib/key/payout-by-hand-service";
import { approveBonus, clearBonusTopup, markPayoutPaid, payMemberByHand, refreshBatch, setBonusAmount } from "@/lib/key/payout-service";
import { sendQuarterAlert } from "@/lib/key/quarter-alert-service";
import { makeCodesReal, makeRealSummary } from "@/lib/key/shopify-check-service";
import { announceDrop, cancelScheduled, createLbhPost, createReply, pinPost, reschedule, resolveFlagged, setPostHidden, unpinPost } from "@/lib/key/lounge-service";

const s = (fd: FormData, k: string) => {
  const v = fd.get(k);
  const t = typeof v === "string" ? v.trim() : "";
  return t.length ? t : null;
};
/**
 * The row a form acts on. The hidden field is named "rowId", never "id": a form control named "id" shadows the
 * form's own id, and React then drops which button was pressed (so "Not now" would run as "Approve").
 */
const rowId = (fd: FormData) => s(fd, "rowId") ?? s(fd, "id");
const dollars = (v: string | null): number | null => {
  if (!v) return null;
  const n = Number.parseFloat(v.replace(/[$,\s]/g, ""));
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : null;
};
const go = (path: string, msg?: string): never => redirect(msg ? `${path}${path.includes("?") ? "&" : "?"}msg=${encodeURIComponent(msg)}` : path);
const who = async () => (await requireTeamMember()).email ?? "team";

/* ----------------------------------------------------------- held sales */

export async function reviewHeldAction(fd: FormData) {
  const by = await who();
  const id = rowId(fd);
  const res = id ? await reviewHeldSale(id, s(fd, "decision") === "approve", by) : { message: "Missing sale." };
  revalidatePath("/key-admin/held");
  go("/key-admin/held", res.message);
}

/* --------------------------------------------------------------- codes */

export async function codeAction(fd: FormData) {
  await who();
  const id = rowId(fd);
  const back = s(fd, "back") ?? "/key-admin/codes";
  if (!id) go(back, "Missing code.");
  const res = s(fd, "op") === "rotate" ? await rotateCode(id!) : await disableCode(id!);
  revalidatePath("/key-admin/codes");
  go(back, res.message);
}

/* -------------------------------------------------- Shopify: make codes real */

export async function makeCodesRealAction() {
  await who();
  const res = await makeCodesReal();
  revalidatePath("/key-admin/shopify");
  revalidatePath("/key-admin/codes");
  go("/key-admin/shopify", makeRealSummary(res));
}

/* ------------------------------------------------------------- receipts */

export async function reviewReceiptAction(fd: FormData) {
  const by = await who();
  const id = rowId(fd);
  if (id) {
    if (s(fd, "decision") === "approve") {
      if (fd.get("mini") === "ship") await setMiniStatus(id, "to_ship");
      else if (fd.get("mini") === "none") await setMiniStatus(id, "none");
      // The shopper types nothing now: the reviewer can set bottles and the LBH amount from the photo.
      const bottles = Number.parseInt(s(fd, "bottles") ?? "", 10);
      await approveReceipt(id, by, false, { bottles: Number.isFinite(bottles) ? bottles : null, totalCents: dollars(s(fd, "total")) });
    } else await rejectReceipt(id, by);
  }
  revalidatePath("/key-admin/receipts");
  go("/key-admin/receipts");
}

/** Make the mini's $0 claim link and email it (again). One draft order per receipt, one email. */
export async function miniClaimAction(fd: FormData) {
  await who();
  const id = rowId(fd);
  const res = id ? await sendMiniClaim(id) : { message: "Missing receipt." };
  revalidatePath("/key-admin/receipts");
  go("/key-admin/receipts?tab=minis", res.message);
}

export async function miniShippedAction(fd: FormData) {
  await who();
  const id = rowId(fd);
  if (id) await setMiniStatus(id, "shipped");
  revalidatePath("/key-admin/receipts");
  go("/key-admin/receipts?tab=minis");
}

/* ---------------------------------------------------------------- posts */

export async function reviewPostAction(fd: FormData) {
  await who();
  const id = rowId(fd);
  if (id) {
    const ad = s(fd, "ad");
    await reviewPost(id, s(fd, "decision") !== "reject", ad === "yes" ? true : ad === "no" ? false : null, s(fd, "note"));
  }
  revalidatePath("/key-admin/posts");
  go("/key-admin/posts");
}

/* ---------------------------------------------------- bonus + payouts */

export async function setBonusAction(fd: FormData) {
  const by = await who();
  const period = s(fd, "period") ?? "";
  const cents = dollars(s(fd, "amount"));
  const res = cents === null ? { message: "Enter a dollar amount." } : await setBonusAmount(period, cents, by);
  revalidatePath("/key-admin");
  go(`/key-admin?period=${encodeURIComponent(period)}`, res.message);
}

/**
 * "Clear top-up" (pot card): team only (who() is the team gate), behind a confirm step (the
 * form only posts from the "Yes, clear it" button, which sends confirm=yes), guarded on the amount
 * the admin saw, and logged (clearBonusTopup writes key.pot.topup_cleared to events).
 */
export async function clearTopupAction(fd: FormData) {
  const by = await who();
  const period = s(fd, "period") ?? "";
  const back = `/key-admin?period=${encodeURIComponent(period)}`;
  if (s(fd, "confirm") !== "yes") go(back, "Not cleared: confirm first.");
  const expected = Number.parseInt(s(fd, "expectCents") ?? "", 10);
  const res = await clearBonusTopup(period, expected, by);
  revalidatePath("/key-admin");
  go(back, res.message);
}

export async function approveBonusAction(fd: FormData) {
  const by = await who();
  const period = s(fd, "period") ?? "";
  if (!parseQuarter(period)) go("/key-admin", "Bad quarter.");
  const res = await approveBonus(period, by);
  revalidatePath("/key-admin");
  go(`/key-admin?period=${encodeURIComponent(period)}`, res.message);
}

/**
 * "Send me a test alert": emails the quarter-end alert now, marked TEST, to the
 * owner address. Team only (who() is the team gate). Sends nothing in mock mode
 * or without Gmail, and never uses up the quarter's one real alert.
 */
export async function sendTestAlertAction(fd: FormData) {
  await who();
  const period = s(fd, "period");
  let message: string;
  try {
    const res = await sendQuarterAlert({ test: true, origin: await appOrigin() });
    message = res.status === "sent" ? "Test alert sent. Check your inbox." : res.status === "skipped" ? `Test alert not sent: ${res.reason}.` : "Test alert not sent.";
  } catch (e) {
    message = `Test alert could not be sent. ${e instanceof Error ? e.message : ""}`.trim();
  }
  go(period && parseQuarter(period) ? `/key-admin?period=${encodeURIComponent(period)}` : "/key-admin", message);
}

/** The ONLY entry point that can move money — and only when KEY_PAYOUTS_LIVE=true. */
export async function approvePayAllAction() {
  const by = await who();
  // Members with nothing usable on file are skipped (their money waits) and reminded by email after the response.
  const res = await approvePayAllAndRemind(by, { defer: (task) => after(task) });
  revalidatePath("/key-admin/payouts");
  go("/key-admin/payouts", res.message);
}

export async function markPaidAction(fd: FormData) {
  const by = await who();
  const id = rowId(fd);
  if (id) await markPayoutPaid(id, by);
  revalidatePath("/key-admin/payouts");
  go("/key-admin/payouts");
}

/** "I already paid this" on a creator in the next batch. Records it; no money moves. */
export async function memberPaidByHandAction(fd: FormData) {
  const by = await who();
  const id = rowId(fd);
  const cents = (k: string) => Number(s(fd, k) ?? NaN);
  const res = id ? await payMemberByHand(id, { cashCents: cents("cashCents"), creditCents: cents("creditCents") }, by) : { message: "Missing creator." };
  revalidatePath("/key-admin/payouts");
  revalidatePath("/key-admin/posts");
  go("/key-admin/payouts", res.message);
}

/** "I already paid this" on one approved in-store video. Records it; no money moves. */
export async function videoPaidByHandAction(fd: FormData) {
  const by = await who();
  const id = rowId(fd);
  const res = id ? await markVideoPaidByHand(id, by) : { message: "Missing video." };
  revalidatePath("/key-admin/payouts");
  revalidatePath("/key-admin/posts");
  go("/key-admin/posts", res.message);
}

export async function undoPaidByHandAction(fd: FormData) {
  const by = await who();
  const id = rowId(fd);
  const res = id ? await undoPaidByHand(id, by) : { message: "Missing payment." };
  revalidatePath("/key-admin/payouts");
  revalidatePath("/key-admin/posts");
  go("/key-admin/payouts", res.message);
}

export async function refreshBatchAction(fd: FormData) {
  await who();
  const id = rowId(fd);
  const res = id ? await refreshBatch(id) : { message: "Missing batch." };
  revalidatePath("/key-admin/payouts");
  go("/key-admin/payouts", res.message);
}

/* ---------------------------------------------------------------- drops */

export async function createDropAction(fd: FormData) {
  await who();
  const product = s(fd, "product");
  const name = s(fd, "name") ?? product;
  if (!name || !product) go("/key-admin/drops", "Pick a product.");
  const close = s(fd, "closesAt");
  const keys = Number.parseInt(s(fd, "keysToRelease") ?? "", 10);
  const drop = await insertDrop({
    name: name!,
    product: product!,
    ultaOnly: fd.get("ultaOnly") === "on",
    brief: s(fd, "brief"),
    hooks: ["hook1", "hook2", "hook3"].map((k) => s(fd, k)).filter((h): h is string => Boolean(h)),
    budgetCapCents: dollars(s(fd, "budgetCap")),
    keysToRelease: Number.isFinite(keys) && keys > 0 ? keys : null,
    releaseNear: s(fd, "releaseNear"),
    openTo: s(fd, "openTo"),
    closesAt: endOfKeyDay(close),
  });
  // A new Drop automatically becomes the pinned Lounge post and lights the alert badge.
  await announceDrop(drop);
  revalidatePath("/key-admin/drops");
  go("/key-admin/drops", `Drop No. ${String(drop.number ?? 1).padStart(2, "0")} is live and pinned in The Lounge.`);
}

export async function closeDropAction(fd: FormData) {
  await who();
  const id = rowId(fd);
  if (id) await closeDrop(id);
  revalidatePath("/key-admin/drops");
  go("/key-admin/drops");
}

/* --------------------------------------------------------------- lounge */

export async function loungePostAction(fd: FormData) {
  const by = await who();
  const dropId = s(fd, "dropId");
  const drop = dropId ? await getDrop(dropId) : null;
  const at = pacificTime(s(fd, "scheduledFor"));
  const res = await createLbhPost({ body: s(fd, "body"), pin: fd.get("pin") === "on", alert: fd.get("alert") === "on", dropId: drop?.id ?? null, scheduledFor: at, by, topic: s(fd, "topic") });
  revalidatePath("/key-admin/lounge");
  go("/key-admin/lounge", res.ok ? (res.scheduled ? "Scheduled." : "Posted to the army.") : res.reason);
}

export async function loungeModerateAction(fd: FormData) {
  const by = await who();
  const id = rowId(fd);
  const op = s(fd, "op");
  const back = s(fd, "back") ?? "/key-admin/lounge";
  if (id) {
    if (op === "pin") await pinPost(id);
    else if (op === "unpin") await unpinPost(id);
    else if (op === "hide") await setPostHidden(id, true);
    else if (op === "unhide") await setPostHidden(id, false);
    else if (op === "approve") await resolveFlagged(id, "approve", by);
    else if (op === "remove") await resolveFlagged(id, "remove", by);
    else if (op === "cancel") await cancelScheduled(id);
    else if (op === "reschedule") {
      const at = pacificTime(s(fd, "scheduledFor"));
      if (at) await reschedule(id, at);
    } else if (op === "reply") await createReply({ postId: id, member: null, body: s(fd, "body"), by });
  }
  revalidatePath("/key-admin/lounge");
  go(back);
}

/* ------------------------------------------------- ship list (scents + VIP boxes) */

export async function giftBoxAction(fd: FormData) {
  const by = await who();
  const id = rowId(fd);
  const tab = s(fd, "tab") === "boxes" ? "?tab=boxes" : "";
  let msg: string | undefined;
  if (id) {
    if (s(fd, "op") === "draft") msg = (await createGiftBoxDraft(id)).message;
    else await markGiftBoxSent(id, by);
  }
  revalidatePath("/key-admin/gift-boxes");
  go(`/key-admin/gift-boxes${tab}`, msg);
}

/** "Change scent": the creator reached out before it shipped. Only an unsent scent request; who and when go in its note. */
export async function changeScentAction(fd: FormData) {
  const by = await who();
  const id = rowId(fd);
  const res = id ? await changeScentRequest(id, s(fd, "scent"), by) : ({ ok: false, reason: "missing" } as const);
  revalidatePath("/key-admin/gift-boxes");
  revalidatePath("/key/card");
  revalidatePath("/key");
  // A draft order already made for it is updated too; if Shopify couldn't, say so (the row keeps the note).
  const draft = res.ok && "draft" in res && res.draft ? (res.draft.ok ? (res.draft.updated ? ` ${res.draft.message}` : "") : ` ${res.draft.message}`) : "";
  const msg = res.ok ? (res.changed ? `Scent changed to ${res.scent}.${draft}` : "No change.") : res.reason === "sent" ? "Already sent: the scent can't change now." : res.reason === "scent" ? "Pick one of this month's scents." : "Request not found.";
  go("/key-admin/gift-boxes", msg);
}

/** This month's scents: the four the "Pick your scent" screen offers (name, picture, optional Shopify variant). */
export async function saveMonthScentsAction(fd: FormData) {
  const by = await who();
  const rows = Array.from({ length: KEY_CONFIG.path.scentSlots }, (_, i) => ({ name: s(fd, `name${i}`), image: s(fd, `image${i}`), customImage: s(fd, `custom${i}`), variantId: s(fd, `variant${i}`) }));
  const saved = await saveMonthScents(rows, by);
  revalidatePath("/key-admin/gift-boxes");
  revalidatePath("/key/onboarding");
  go("/key-admin/gift-boxes?tab=month", `Saved. Creators now pick from: ${saved.map((x) => x.name).join(", ")}.`);
}

/* ------------------------------------------------------ members + waitlist */

export async function grantKeysAction(fd: FormData) {
  await who();
  const id = rowId(fd);
  const grant = Number.parseInt(s(fd, "grant") ?? "0", 10);
  const next = id && Number.isFinite(grant) && grant !== 0 && Math.abs(grant) <= 100 ? await grantKeys(id, grant) : null;
  revalidatePath("/key-admin/members");
  go("/key-admin/members", next === null ? "Enter how many Keys to grant." : `Done — they now have ${next} ${next === 1 ? "Key" : "Keys"}.`);
}

/** Members & Keys → Change code: a new word + main code for a creator who is already in. Their old one keeps working and paying. */
export async function changeCodeAction(fd: FormData) {
  const by = await who();
  const id = rowId(fd);
  const word = s(fd, "word");
  const res = !id ? { message: "Missing member." } : !word ? { message: "Type the new code." } : await changeMemberWord(id, word, by);
  revalidatePath("/key-admin/members");
  revalidatePath("/key-admin/codes");
  go("/key-admin/members", res.message);
}

/**
 * Set a creator's payout method and handle for them (they replied to the "your video is approved" email with it).
 * On the in-store video row, Members & Keys and Payouts. Same rules as the creator's own form.
 */
export async function setMemberPayoutAction(fd: FormData) {
  await who();
  const id = rowId(fd);
  const asked = s(fd, "back");
  const back = asked === "/key-admin/members" || asked === "/key-admin/payouts" ? asked : "/key-admin/posts";
  const res = !id ? { message: "Missing member." } : await setMemberPayoutByTeam(id, s(fd, "payoutMethod"), s(fd, "payoutHandle"));
  for (const p of ["/key-admin/posts", "/key-admin/members", "/key-admin/payouts"]) revalidatePath(p);
  go(back, res.message);
}

export async function memberStatusAction(fd: FormData) {
  await who();
  const id = rowId(fd);
  const status = s(fd, "status");
  // Paused by hand is recorded as such; back to active from paused is an un-pause (a fresh 30 days).
  if (id && (status === "active" || status === "paused" || status === "removed")) await changeMemberStatus(id, status);
  revalidatePath("/key-admin/members");
  go("/key-admin/members", status === "active" && s(fd, "op") === "unpause" ? "Un-paused. They have a fresh 30 days." : undefined);
}

/** Members & Keys → Add to VIP / Remove from VIP (the VIP List: free scent, VIP box, future drops). */
export async function vipAction(fd: FormData) {
  await who();
  const id = rowId(fd);
  const on = s(fd, "op") === "add";
  const ok = id ? await setVip(id, on) : false;
  revalidatePath("/key-admin/members");
  go("/key-admin/members", ok ? (on ? "Added to the VIP List." : "Removed from the VIP List.") : "Member not found.");
}

export async function waitlistAction(fd: FormData) {
  await who();
  const id = rowId(fd);
  if (id && s(fd, "op") === "decline") {
    // "Not now → trial": the same trial as skipping every proof (one code, one link, one email; a double tap makes none twice).
    const res = await trialFromWaitlist(id, { origin: await appOrigin() });
    revalidatePath("/key-admin/waitlist");
    go("/key-admin/waitlist", notNowMessage(res));
  }
  // Approve / Resend: make the one-time link, email it, then show how it went.
  // `current` is the link this row was showing, so a double tap can't make (or email) two.
  const current = fd.get("current");
  const res = id ? await inviteFromWaitlist(id, typeof current === "string" ? current.trim() || null : undefined, await appOrigin()) : null;
  revalidatePath("/key-admin/waitlist");
  if (!res?.ok) go("/key-admin/waitlist", "Couldn't find that person on the waitlist.");
  else go(`/key-admin/waitlist?invite=${res.inviteId}`);
}

/**
 * Members & Keys → "Approved · not signed up yet" → Edit email: fix a mistyped address, move their
 * trial code to it, and send their Key or trial email again (fix-email-service.ts).
 */
/** Members & Keys → "Approved · not signed up yet" → Approve: a trial applicant goes straight into the program (trial-approve-service.ts). */
export async function approveTrialAction(fd: FormData) {
  await who();
  const id = rowId(fd);
  const msg = id ? trialApproveMessage(await approveFromTrial(id, { origin: await appOrigin() })) : "Missing application.";
  revalidatePath("/key-admin/members");
  revalidatePath("/key-admin/waitlist");
  go("/key-admin/members", msg);
}

export async function fixEmailAction(fd: FormData) {
  await who();
  const id = rowId(fd);
  const msg = id ? fixEmailMessage(await fixApplicantEmail(id, s(fd, "email"), { origin: await appOrigin() })) : "Missing application.";
  revalidatePath("/key-admin/members");
  revalidatePath("/key-admin/waitlist");
  go("/key-admin/members", msg);
}

/**
 * Waitlist → Suspected spam (bot checks, Dec 10 2026), and "Mark spam" on a trial row.
 *  - trial:   "Not spam → trial" — the normal trial (code + trial email).
 *  - waitlist: "Not spam → waitlist" — back in the normal line; nothing is sent.
 *  - archive: hidden for good (never deleted).
 *  - mark:    a trial row → its trial code switched off in Shopify, its unused link retired, into Suspected spam.
 * Each is one guarded update, so a double tap does it once.
 */
export async function spamAction(fd: FormData) {
  const by = await who();
  const id = rowId(fd);
  const op = s(fd, "op");
  const back = "/key-admin/waitlist";
  if (!id) go(back, "Missing application.");
  let msg: string;
  if (op === "mark") msg = markSpamMessage(await markTrialSpam(id!, { by }));
  else if (op === "archive") msg = (await archiveSpam(id!)).message;
  else if (op === "waitlist") msg = (await spamToWaitlist(id!)).message;
  else if (op === "trial") {
    const res = await spamToTrial(id!, { origin: await appOrigin() });
    msg = res.kind === "not_spam" ? "That one is not in Suspected spam any more (or it was a trial before: use Not spam → waitlist)." : notNowMessage(res);
  } else msg = "Unknown action.";
  revalidatePath(back);
  go(back, msg);
}
