"use server";

import { redirect } from "next/navigation";
import { KEY_CONFIG } from "@/lib/key/config";
import { mergeReceiptFields, ocr, receiptStorageKey, storage } from "@/lib/key/adapters";
import { normalizeDate } from "@/lib/key/receipts";
import { getMemberByVanity } from "@/lib/key/service";
import { submitReceipt } from "@/lib/key/sales-service";

const s = (fd: FormData, k: string) => {
  const v = fd.get(k);
  const t = typeof v === "string" ? v.trim() : "";
  return t.length ? t.slice(0, 300) : null;
};

/**
 * Public Receipt Drop. The photo is stored (Vercel Blob or mock), read by the
 * receipt reader when one is configured (Claude vision) and merged with what
 * the shopper typed; then the receipt rules decide: duplicate, auto-approve
 * or review. One mini per receipt, per person and per address.
 */
export async function submitReceiptAction(fd: FormData) {
  const word = (s(fd, "word") ?? "").toLowerCase();
  const postRaw = Number.parseInt(s(fd, "post") ?? "", 10);
  const postNumber = Number.isFinite(postRaw) && postRaw > 0 && postRaw < 10_000 ? postRaw : null;
  const suffix = postNumber ? `&p=${postNumber}` : "";
  const back = (err: string) => redirect(`/r/${encodeURIComponent(word)}?err=${err}${suffix}`);
  const member = await getMemberByVanity(word);
  if (!member || member.status !== "active") back("creator");

  const file = fd.get("photo");
  if (!(file instanceof File) || file.size === 0) back("photo");
  const photo = file as File;
  if (photo.size > KEY_CONFIG.receipts.maxUploadBytes || !photo.type.startsWith("image/")) back("photo");

  const email = s(fd, "email")?.toLowerCase() ?? null;
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) back("email");
  const mini = s(fd, "mini");
  if (!mini || !(KEY_CONFIG.receipts.minis as readonly string[]).includes(mini)) back("mini");
  const shipTo = {
    name: s(fd, "shipName"),
    address1: s(fd, "address1"),
    address2: s(fd, "address2"),
    city: s(fd, "city"),
    province: s(fd, "province"),
    zip: s(fd, "zip"),
    country: s(fd, "country") ?? "US",
  };
  if (!shipTo.address1 || !shipTo.city || !shipTo.zip) back("address");

  const bytes = await photo.arrayBuffer();
  const ext = photo.name.split(".").pop() ?? "jpg";
  const [stored, parsed] = await Promise.all([storage().put(receiptStorageKey(word, ext), bytes, photo.type), ocr().parseReceipt({ bytes, mediaType: photo.type })]);
  const totalRaw = s(fd, "total");
  const total = totalRaw ? Math.round(Number.parseFloat(totalRaw.replace(/[$,]/g, "")) * 100) : null;
  const bottlesRaw = Number.parseInt(s(fd, "bottles") ?? "1", 10);
  const fields = mergeReceiptFields(parsed, {
    receiptNumber: s(fd, "receiptNumber"),
    storeNumber: s(fd, "storeNumber"),
    purchaseDate: normalizeDate(s(fd, "purchaseDate")) || null,
    totalCents: total !== null && Number.isFinite(total) && total > 0 ? total : null,
    bottles: Number.isFinite(bottlesRaw) ? Math.min(Math.max(bottlesRaw, 1), 20) : 1,
  });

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
    miniPick: mini,
    shopperEmail: email!,
    shipTo,
    ocr: parsed,
  });
  redirect(`/r/${encodeURIComponent(word)}?done=${res.status}${res.sendMini ? "" : "&mini=0"}`);
}
