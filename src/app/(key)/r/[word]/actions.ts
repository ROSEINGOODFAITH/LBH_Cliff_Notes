"use server";

import { redirect } from "next/navigation";
import { KEY_CONFIG } from "@/lib/key/config";
import { mergeReceiptFields, ocr, receiptStorageKey, safePut, UPLOAD_FAILED } from "@/lib/key/adapters";
import { checkReceiptDrop, receiptPageOpen, receiptPostNumber } from "@/lib/key/receipts";
import { getMemberByVanity } from "@/lib/key/service";
import { submitReceipt } from "@/lib/key/sales-service";

const s = (fd: FormData, k: string) => {
  const v = fd.get(k);
  const t = typeof v === "string" ? v.trim() : "";
  return t.length ? t.slice(0, 300) : null;
};

/** The first real photo sent: the camera input, else the "choose a photo" one. */
function photoOf(fd: FormData): File | null {
  for (const k of ["photo", "photoPick"]) {
    for (const v of fd.getAll(k)) if (v instanceof File && v.size > 0) return v;
  }
  return null;
}

/**
 * Public Receipt Drop. The shopper sends a photo, an email and a mini, nothing
 * else. The photo is stored (Vercel Blob or mock) and read by the receipt
 * reader (Claude vision) when one is on. When the reader is off or unsure,
 * the receipt goes to review in the Back Room; the shopper is never asked.
 * Then the receipt rules decide: duplicate, auto-approve or review. On
 * approval the shopper is emailed a $0 Shopify link to claim the mini.
 */
export async function submitReceiptAction(fd: FormData) {
  const word = (s(fd, "word") ?? "").toLowerCase().replace(/[^a-z]/g, "").slice(0, 20);
  const postNumber = receiptPostNumber(s(fd, "post"));
  const base = `/r/${encodeURIComponent(word)}${postNumber ? `/${postNumber}` : ""}`;
  const member = await getMemberByVanity(word);
  // Paused creators too: submitReceipt holds it for David ("Creator paused"), the shopper sees the usual thanks.
  if (!member || !receiptPageOpen(member.status)) redirect(`${base}?err=creator`);

  const photo = photoOf(fd);
  const check = checkReceiptDrop({ photo: photo ? { size: photo.size, type: photo.type } : null, email: s(fd, "email"), mini: s(fd, "mini") });
  if (!check.ok) redirect(`${base}?err=${check.err}`);
  const { email, mini } = check as { ok: true; email: string; mini: string };

  const bytes = await photo!.arrayBuffer();
  const ext = (photo!.name.split(".").pop() ?? "jpg").replace(/[^a-z0-9]/gi, "").slice(0, 5) || "jpg";
  // A photo that can't be stored never loses the receipt: it still goes to review, marked "photo didn't upload".
  const [storedUrl, parsed] = await Promise.all([safePut(receiptStorageKey(word, ext), bytes, photo!.type), ocr().parseReceipt({ bytes, mediaType: photo!.type })]);
  const stored = { url: storedUrl ?? UPLOAD_FAILED };
  // No stored photo = nothing for the team to look at later: always review, never auto-approve.
  const ocrUnsure = !storedUrl || parsed.provider === "manual" || parsed.confidence < KEY_CONFIG.receipts.ocrMinConfidence;
  const fields = mergeReceiptFields(parsed, {});

  const res = await submitReceipt({
    member: member!,
    postNumber,
    imageUrl: stored.url,
    receiptNumber: fields.receiptNumber,
    storeNumber: fields.storeNumber,
    purchaseDate: fields.purchaseDate,
    totalCents: fields.totalCents,
    bottles: Math.min(Math.max(fields.bottles ?? 1, 1), 20),
    ocrSawNoLbhItem: fields.ocrSawNoLbhItem,
    ocrUnsure,
    miniPick: mini,
    shopperEmail: email,
    shipTo: null,
    ocr: parsed,
  });
  redirect(`${base}?done=${res.status}${res.sendMini ? "" : "&mini=0"}`);
}
