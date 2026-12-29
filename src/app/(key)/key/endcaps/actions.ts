"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { inStoreOffer, inStoreReceivedLine, IN_STORE_REFUSAL } from "@/lib/key/instore";
import { attachInStorePostLink, memberInStore, requestInStoreVideo } from "@/lib/key/instore-service";
import { alertInStoreVideo } from "@/lib/key/owner-alerts-service";
import { requireKeyMember } from "@/lib/key/session";
import { ultaDoor } from "@/lib/key/ulta-doors";

/** What the endcap page shows after "Send": the success screen needs the store, the timing and the spots used. */
export type SendInStoreResult = { ok: true; store: string; used: number; max: number; timing: string } | { ok: false; message: string };

/**
 * Creator: send an in-store video in for approval from the endcap page: the uploaded file and/or
 * a post link, the store, and (during the week) the ad terms box. Every rule is the server's
 * (requestInStoreVideo): up to 5, a store on the list, a file or a link, terms during the week.
 * The owner is emailed after the response (never in the creator's way).
 */
export async function sendInStoreVideoAction(fd: FormData): Promise<SendInStoreResult> {
  const { member } = await requireKeyMember();
  const str = (k: string, max = 100) => {
    const v = fd.get(k);
    return typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null;
  };
  const now = new Date();
  const offer = inStoreOffer(now);
  const storeNum = str("storeNum");
  const videoPath = str("videoPath", 300);
  const postUrl = str("postUrl", 500);
  // The ad terms box. Whether it is required is decided on the server (inStoreOffer), never by the form.
  const acceptedTerms = fd.get("acceptTerms") === "yes";
  let postId = str("postId");
  let savedUrl: string | null = null;
  if (postUrl) {
    // Don't save a link on their post for a request that is about to be refused anyway.
    if (!storeNum || !ultaDoor(storeNum)) return { ok: false, message: IN_STORE_REFUSAL.no_store };
    if (offer.coversAds && !acceptedTerms) return { ok: false, message: IN_STORE_REFUSAL.no_terms };
    const link = await attachInStorePostLink(member, postId, postUrl);
    if (!link.ok) return { ok: false, message: link.message };
    postId = link.postId;
    savedUrl = link.url;
  }
  const res = await requestInStoreVideo(member, { postId, storeNum, videoPath, acceptedTerms, now });
  for (const p of ["/key/endcaps", "/key/submit", "/key"]) revalidatePath(p);
  if (!res.ok) return { ok: false, message: res.message };
  const mine = await memberInStore(member.id, now);
  after(() => alertInStoreVideo(member, { store: res.store ?? "", storeNum: res.storeNum ?? storeNum, hasFile: Boolean(videoPath), postUrl: savedUrl, n: mine.used, max: mine.max, at: now }));
  return { ok: true, store: res.store ?? "", used: mine.used, max: mine.max, timing: inStoreReceivedLine(offer) };
}
