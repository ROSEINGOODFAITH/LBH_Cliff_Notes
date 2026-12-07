"use server";

import { redirect } from "next/navigation";
import { KEY_CONFIG } from "@/lib/key/config";
import { mergeReceiptFields, ocr, receiptStorageKey, storage } from "@/lib/key/adapters";
import { normalizeDate } from "@/lib/key/receipts";
import { getMemberByVanity, submitReceipt } from "@/lib/key/service";

const s = (fd: FormData, k: string) => {
  const v = fd.get(k);
  const t = typeof v === "string" ? v.trim() : "";
  return t.length ? t : null;
};

export async function submitReceiptAction(fd: FormData) {
  const word = (s(fd, "word") ?? "").toLowerCase();
  const back = (err: string) => redirect(`/r/${encodeURIComponent(word)}?err=${err}`);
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

  const ext = photo.name.split(".").pop() ?? "jpg";
  const stored = await storage().put(receiptStorageKey(word, ext), photo, photo.type);
  const parsed = await ocr().parseReceipt(stored.url);
  const totalRaw = s(fd, "total");
  const total = totalRaw ? Math.round(Number.parseFloat(totalRaw.replace(/[$,]/g, "")) * 100) : null;
  const bottlesRaw = Number.parseInt(s(fd, "bottles") ?? "1", 10);
  const fields = mergeReceiptFields(parsed, {
    receiptNumber: s(fd, "receiptNumber"),
    storeNumber: s(fd, "storeNumber"),
    purchaseDate: normalizeDate(s(fd, "purchaseDate")) || null,
    totalCents: total !== null && Number.isFinite(total) ? total : null,
    bottles: Number.isFinite(bottlesRaw) ? Math.min(Math.max(bottlesRaw, 1), 20) : 1,
  });

  const res = await submitReceipt({
    member: member!,
    imageUrl: stored.url,
    receiptNumber: fields.receiptNumber,
    storeNumber: fields.storeNumber,
    purchaseDate: fields.purchaseDate,
    totalCents: fields.totalCents,
    bottles: fields.bottles ?? 1,
    miniPick: mini,
    shopperEmail: email!,
    shipTo,
    ocr: parsed,
  });
  redirect(`/r/${encodeURIComponent(word)}?done=${res.status}`);
}
