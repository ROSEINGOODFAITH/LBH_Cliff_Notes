"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { PAYOUT_CHOICE_ERROR, judgePayoutChoice, payoutMethodName } from "@/lib/key/payout-choice";
import { savePayoutChoiceByCreator } from "@/lib/key/payout-choice-service";
import { requireKeyMember } from "@/lib/key/session";

export type SavePayoutResult = { ok: true; method: string; name: string; to: string | null } | { ok: false; message: string };

/**
 * Creator: save how they are paid from the payout page (the page the "your video is approved"
 * email opens). The rules are the same as My Card's (judgePayoutChoice); here PayPal or Venmo
 * must come with somewhere to send it, so nobody leaves with a cash method and nothing behind it.
 */
export async function savePayoutAction(fd: FormData): Promise<SavePayoutResult> {
  const { member } = await requireKeyMember();
  const str = (k: string) => {
    const v = fd.get(k);
    return typeof v === "string" && v.trim() ? v.trim().slice(0, 200) : null;
  };
  const method = str("payoutMethod");
  if (!method) return { ok: false, message: "Pick one first." };
  const verdict = judgePayoutChoice({ method, handle: str("payoutHandle"), current: member, requireHandle: true });
  if (!verdict.ok) return { ok: false, message: PAYOUT_CHOICE_ERROR[verdict.error] };
  // Saved first; the owner is told after the response ("@handle set their payout"), and only when it is new or changed.
  await savePayoutChoiceByCreator(member, verdict, { defer: (task) => after(task) });
  for (const p of ["/key/payout", "/key/card", "/key/endcaps", "/key"]) revalidatePath(p);
  return { ok: true, method: verdict.method, name: payoutMethodName(verdict.method), to: verdict.method === "store_credit" ? member.email ?? null : verdict.handle };
}
