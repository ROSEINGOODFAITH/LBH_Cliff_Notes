"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireTeamMember } from "@/lib/auth";
import { appOrigin } from "@/lib/key/session";
import { addPrebuiltCreator, withdrawPrebuiltCreator } from "@/lib/key/prebuilt-service";
import { confirmMoved, setMemberRates } from "@/lib/key/prebuilt-store";
import { parseRatePercent, ratesSummary } from "@/lib/key/rates";

/**
 * Back Room actions for pre-built accounts: "Add a creator", a member's own
 * rates, and the Simple Affiliate reminder. Every one is team only
 * (requireTeamMember is the gate). None of them moves money, changes a Shopify
 * discount, or logs what was typed.
 */

const s = (fd: FormData, k: string) => {
  const v = fd.get(k);
  const t = typeof v === "string" ? v.trim() : "";
  return t.length ? t.slice(0, 300) : null;
};
const go = (path: string, msg?: string): never => redirect(msg ? `${path}${path.includes("?") ? "&" : "?"}msg=${encodeURIComponent(msg)}` : path);
const who = async () => (await requireTeamMember()).email ?? "team";
/** Only these Back Room pages may be returned to. */
const backTo = (fd: FormData, fallback: string) => {
  const b = s(fd, "back") ?? "";
  return /^\/key-admin\/(members|waitlist|add-creator)(\?invite=[0-9a-f-]{36})?$/.test(b) ? b : fallback;
};

const FIELDS = ["name", "email", "tiktok", "instagram", "code", "word", "discount", "linkRate", "ultaRate", "shopifyDiscountId"] as const;
export type AddCreatorValues = Record<(typeof FIELDS)[number], string> & { fromSimpleAffiliate: boolean; emailNow: boolean };
export type AddCreatorState = { errors: string[]; values: AddCreatorValues };

/**
 * "Add a creator". On a problem the form comes back with what was typed and
 * one plain sentence per problem (nothing typed ever goes into a URL). On
 * success: the confirmation for the new Key.
 */
export async function addCreatorAction(_prev: AddCreatorState | null, fd: FormData): Promise<AddCreatorState> {
  const by = await who();
  const values = { ...(Object.fromEntries(FIELDS.map((k) => [k, s(fd, k) ?? ""])) as Record<(typeof FIELDS)[number], string>), fromSimpleAffiliate: fd.get("fromSimpleAffiliate") === "on", emailNow: fd.get("emailNow") === "on" };
  let res: Awaited<ReturnType<typeof addPrebuiltCreator>>;
  try {
    res = await addPrebuiltCreator(values, by, await appOrigin());
  } catch {
    return { errors: ["That didn't save. Nothing was sent. Try again."], values };
  }
  if (!res.ok) return { errors: res.errors, values };
  revalidatePath("/key-admin/waitlist");
  redirect(`/key-admin/add-creator?invite=${res.inviteId}`);
}

/** Members & Keys: set (or clear) one member's own rates. New sales only; credited sales keep their rate. */
export async function memberRatesAction(fd: FormData) {
  await who();
  const id = s(fd, "rowId");
  const link = parseRatePercent(s(fd, "linkRate"), "The link and code rate");
  const ulta = parseRatePercent(s(fd, "ultaRate"), "The Ulta receipt rate");
  if (!id) go("/key-admin/members", "Missing member.");
  if (!link.ok) go("/key-admin/members", link.reason);
  if (!ulta.ok) go("/key-admin/members", ulta.reason);
  if (!link.ok || !ulta.ok) return;
  const rates = { commissionRateBps: link.bps, ultaReceiptRateBps: ulta.bps };
  const saved = await setMemberRates(id!, rates);
  revalidatePath("/key-admin/members");
  go("/key-admin/members", saved ? `Saved. ${saved.handle} now earns ${ratesSummary(rates)}. New sales only: sales already credited keep the rate they were credited at.` : "Couldn't find that member.");
}

/** "Done in Simple Affiliate": records who confirmed and when, and clears the reminder. */
export async function simpleAffiliateDoneAction(fd: FormData) {
  const by = await who();
  const id = s(fd, "rowId");
  const back = backTo(fd, "/key-admin/members");
  const res = id ? await confirmMoved(id, by) : { message: "Missing person." };
  revalidatePath("/key-admin/members");
  revalidatePath("/key-admin/waitlist");
  go(back, res.message);
}

/** Take back a pre-built Key before the person has joined (archived, never deleted). */
export async function withdrawPrebuiltAction(fd: FormData) {
  await who();
  const id = s(fd, "rowId");
  const res = id ? await withdrawPrebuiltCreator(id) : { message: "Missing person." };
  revalidatePath("/key-admin/waitlist");
  go("/key-admin/add-creator", res.message);
}
