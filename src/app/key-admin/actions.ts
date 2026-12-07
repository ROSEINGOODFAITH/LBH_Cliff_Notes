"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireTeamMember } from "@/lib/auth";
import { parseQuarter } from "@/lib/key/pools";
import {
  approveAndPayAll,
  approveQuarterSnapshot,
  approveReceipt,
  closeDrop,
  createDrop,
  inviteFromWaitlist,
  rejectReceipt,
  reviewPost,
  saveQuarterSnapshot,
} from "@/lib/key/service";

const s = (fd: FormData, k: string) => {
  const v = fd.get(k);
  const t = typeof v === "string" ? v.trim() : "";
  return t.length ? t : null;
};

export async function reviewReceiptAction(fd: FormData) {
  const team = await requireTeamMember();
  const id = s(fd, "id");
  if (!id) return;
  if (s(fd, "decision") === "approve") await approveReceipt(id, team.email ?? "team");
  else await rejectReceipt(id, team.email ?? "team");
  revalidatePath("/key-admin/receipts");
}

export async function reviewPostAction(fd: FormData) {
  await requireTeamMember();
  const id = s(fd, "id");
  if (!id) return;
  const ad = s(fd, "ad");
  await reviewPost(id, s(fd, "decision") === "approve", ad === "yes" ? true : ad === "no" ? false : null, s(fd, "note"));
  revalidatePath("/key-admin/posts");
}

export async function approvePayAllAction() {
  const team = await requireTeamMember();
  const res = await approveAndPayAll(team.email ?? "team");
  revalidatePath("/key-admin/payouts");
  redirect(`/key-admin/payouts?msg=${encodeURIComponent(res.message)}`);
}

export async function createDropAction(fd: FormData) {
  await requireTeamMember();
  const name = s(fd, "name");
  const product = s(fd, "product");
  if (!name || !product) redirect("/key-admin/drops?err=1");
  const close = s(fd, "closesAt");
  await createDrop({ name, product, ultaOnly: fd.get("ultaOnly") === "on", brief: s(fd, "brief"), closesAt: close ? new Date(`${close}T23:59:59`) : null });
  revalidatePath("/key-admin/drops");
  redirect("/key-admin/drops");
}

export async function closeDropAction(fd: FormData) {
  await requireTeamMember();
  const id = s(fd, "id");
  if (id) await closeDrop(id);
  revalidatePath("/key-admin/drops");
}

export async function snapshotQuarterAction(fd: FormData) {
  await requireTeamMember();
  const q = parseQuarter(s(fd, "period") ?? "");
  if (!q) redirect("/key-admin?msg=Bad%20quarter");
  await saveQuarterSnapshot(q);
  revalidatePath("/key-admin");
  redirect(`/key-admin?period=${q.label}&msg=${encodeURIComponent(`Saved preview for ${q.label}`)}`);
}

export async function approveQuarterAction(fd: FormData) {
  const team = await requireTeamMember();
  const period = s(fd, "period") ?? "";
  const res = await approveQuarterSnapshot(period, team.email ?? "team");
  revalidatePath("/key-admin");
  redirect(`/key-admin?period=${period}&msg=${encodeURIComponent(res.message)}`);
}

export async function inviteWaitlistAction(fd: FormData) {
  await requireTeamMember();
  const id = s(fd, "id");
  const inv = id ? await inviteFromWaitlist(id) : null;
  revalidatePath("/key-admin/waitlist");
  redirect(inv ? `/key-admin/waitlist?token=${inv.token}` : "/key-admin/waitlist");
}
