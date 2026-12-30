"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireTeamMember } from "@/lib/auth";
import { addRefunds, markRefundPaidByHand, payRefunds, previewRefunds, refreshRefundBatch, releaseRefundBatch, removeRefund, restoreRefund, setRefundDetails, undoRefundPaidByHand, type RefundPreview } from "@/lib/key/refund-service";
import { isRefundId, parseConfirmed, readRefund, refundWaitingFor, type RefundFields } from "@/lib/key/refunds";
import { keyIsoDay } from "@/lib/key/time";

/** End cap photo refunds (Back Room → Refunds). Every action checks the team first. Messages never carry a customer's name or details: they end up in the address bar. */
const PAGE = "/key-admin/refunds";
const s = (fd: FormData, k: string) => {
  const v = fd.get(k);
  const t = typeof v === "string" ? v.trim() : "";
  return t.length ? t : null;
};
const who = async () => (await requireTeamMember()).email ?? "team";
const back = (msg: string): never => {
  revalidatePath(PAGE);
  redirect(`${PAGE}?msg=${encodeURIComponent(msg)}`);
};

/* ---------------------------------------------------------------- adding */

export interface AddOneState {
  formKey: string;
  ok: boolean;
  message: string;
  errors: string[];
  /** What was typed, handed back so a mistake doesn't clear the form. */
  fields: Partial<RefundFields>;
}

export async function addRefundAction(_prev: AddOneState | null, fd: FormData): Promise<AddOneState> {
  const by = await who();
  const fields = Object.fromEntries((["name", "amount", "items", "store", "receivedOn", "photoApprovedOn", "method", "handle", "externalId"] as const).map((k) => [k, s(fd, k)])) as RefundFields;
  const key = s(fd, "formKey");
  const formKey = isRefundId(key) ? key : randomUUID();
  const r = readRefund(fields, keyIsoDay(new Date()));
  if (!r.ok) return { formKey, ok: false, message: "Not added yet:", errors: r.errors, fields };
  const res = await addRefunds([{ line: 1, refund: r.refund }], formKey, by);
  revalidatePath(PAGE);
  if (!res.added) return { formKey: randomUUID(), ok: false, message: "Not added: this one is already on the list (or was removed from it).", errors: [], fields: {} };
  return { formKey: randomUUID(), ok: true, message: `Added. ${refundWaitingFor(r.refund) ?? "Ready to pay"}.`, errors: [], fields: {} };
}

export interface PasteState {
  step: "edit" | "preview";
  formKey: string;
  text: string;
  preview: RefundPreview | null;
  message: string | null;
}

/** The paste box: "preview" only reads; "add" reads the same text again and adds the good rows. */
export async function pasteRefundsAction(_prev: PasteState | null, fd: FormData): Promise<PasteState> {
  const by = await who();
  const raw = fd.get("text");
  const text = typeof raw === "string" ? raw.slice(0, 200_000) : "";
  const op = s(fd, "op");
  const key = s(fd, "formKey");
  if (op === "back") return { step: "edit", formKey: randomUUID(), text, preview: null, message: null };
  if (!text.trim()) return { step: "edit", formKey: randomUUID(), text: "", preview: null, message: "Paste some rows first." };
  const preview = await previewRefunds(text);
  if (op !== "add" || !isRefundId(key)) return { step: "preview", formKey: randomUUID(), text, preview, message: null };
  const res = await addRefunds(preview.rows.map((r) => ({ line: r.line, refund: r.refund })), key, by);
  revalidatePath(PAGE);
  const parts = [`${res.added} added.`, res.skippedLines.length ? `${res.skippedLines.length} skipped, already on the list (row ${res.skippedLines.join(", ")}).` : "", preview.bad.length ? `${preview.bad.length} not added. They are still in the box: fix them and check again.` : ""];
  return { step: "edit", formKey: randomUUID(), text: preview.bad.map((b) => b.raw).join("\n"), preview: preview.bad.length ? { rows: [], bad: preview.bad.map((b, i) => ({ ...b, line: i + 1 })) } : null, message: parts.filter(Boolean).join(" ") };
}

/* --------------------------------------------------------------- one row */

export async function setRefundDetailsAction(fd: FormData) {
  await who();
  back((await setRefundDetails(s(fd, "rowId") ?? "", { amount: s(fd, "amount"), method: s(fd, "method"), handle: s(fd, "handle"), photoApprovedOn: s(fd, "photoApprovedOn") })).message);
}

export async function refundRowAction(fd: FormData) {
  const by = await who();
  const id = s(fd, "rowId") ?? "";
  const op = s(fd, "op");
  const res = op === "paid" ? await markRefundPaidByHand(id, by) : op === "undo" ? await undoRefundPaidByHand(id) : op === "remove" ? await removeRefund(id) : op === "restore" ? await restoreRefund(id) : { message: "Nothing changed." };
  back(res.message);
}

/* ---------------------------------------------------------------- paying */

/**
 * Sends money, and only when KEY_PAYOUTS_LIVE=true. The form is the confirm step: it posts back the
 * exact list that was on screen, and payRefunds pays that list or nothing.
 */
export async function payRefundsAction(fd: FormData) {
  const by = await who();
  back((await payRefunds(parseConfirmed(s(fd, "confirmed")), by)).message);
}

export async function refreshRefundBatchAction(fd: FormData) {
  await who();
  back((await refreshRefundBatch(s(fd, "rowId") ?? "", s(fd, "providerBatchId"))).message);
}

export async function releaseRefundBatchAction(fd: FormData) {
  const by = await who();
  back((await releaseRefundBatch(s(fd, "rowId") ?? "", by, fd.get("notInPaypal") === "on")).message);
}
