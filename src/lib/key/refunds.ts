/**
 * End cap photo refunds: the rules (Dec 30 2026). Pure: no DB, no I/O. The database side is
 * refund-service.ts. Unit tested in tests/key-refunds.test.ts.
 *
 * A customer sends a photo of the Ulta end cap, David approves it, and they are refunded by PayPal
 * or Venmo. They are customers, not Key members: nothing here touches members, the sales ledger or
 * creator payouts. Amounts are paid exactly as typed; there is no tax math.
 */
import { formatMoney } from "./money";
import { PAYOUT_CHOICE_ERROR, payoutMethodName } from "./payout-choice";
import { recipientFor } from "./adapters/payouts";

export type RefundMethod = "paypal" | "venmo";
export type RefundStatus = "waiting" | "ready" | "sending" | "check" | "sent" | "unclaimed" | "returned" | "failed" | "paid_by_hand";

/** A typo guard, not a program rule: a single refund above this is turned away when it is typed in. */
export const REFUND_MAX_CENTS = 100_000;
/** A batch still "sending" after this long never got its answer saved: it is shown as "check PayPal". */
export const REFUND_STUCK_MS = 2 * 60_000;
/** "It is not in PayPal" is only accepted this long after the send, so a slow request can't land afterwards. */
export const REFUND_RELEASE_AFTER_MS = 10 * 60_000;

/** Not paid, and nothing on its way: these can be edited, paid by hand or removed. */
export const REFUND_OPEN: RefundStatus[] = ["waiting", "ready", "failed", "returned"];

/* ---------------------------------------------------------- destinations */

export type RefundDetails = { ok: true; method: RefundMethod | null; handle: string | null } | { ok: false; error: string };

/** Judge typed payment details. Nothing typed is fine (they wait); something that can't be paid is refused. */
export function judgeRefundDetails(method: string | null | undefined, handle: string | null | undefined): RefundDetails {
  const m = (method ?? "").toLowerCase().replace(/[^a-z]/g, "");
  const h = (handle ?? "").replace(/\s+/g, " ").trim();
  if (m && m !== "paypal" && m !== "venmo") return { ok: false, error: `Pay by PayPal or Venmo, not "${(method ?? "").trim().slice(0, 40)}".` };
  if (!m) return h ? { ok: false, error: "Say if it is PayPal or Venmo." } : { ok: true, method: null, handle: null };
  const way = m as RefundMethod;
  if (!h) return { ok: true, method: way, handle: null };
  if (h.length > 200 || !recipientFor(way, h).ok) return { ok: false, error: PAYOUT_CHOICE_ERROR[way] };
  return { ok: true, method: way, handle: h };
}

type Payable = { method: string | null; handle: string | null; photoApprovedOn: string | null };

const usable = (r: Pick<Payable, "method" | "handle">) => ((r.method === "paypal" || r.method === "venmo") ? recipientFor(r.method, r.handle) : null);

/** Why a refund is not ready, in plain words. Null = ready to pay. */
export function refundWaitingFor(r: Payable): string | null {
  const to = usable(r);
  const missing = [...(to?.ok ? [] : [!r.method ? "PayPal or Venmo details" : r.method === "paypal" ? "their PayPal email" : "their Venmo phone or @handle"]), ...(r.photoApprovedOn ? [] : ["the photo to be approved"])];
  return missing.length ? `Waiting for ${missing.join(" and ")}` : null;
}

export const openStatus = (r: Payable): "ready" | "waiting" => (refundWaitingFor(r) ? "waiting" : "ready");

/** Where the money really goes, as PayPal gets it: "PayPal · ana@example.com", "Venmo · +1 (310) 555-0142", "Venmo · @ana-b". */
export function refundDestination(r: Pick<Payable, "method" | "handle">): string {
  const to = usable(r);
  if (!to?.ok) return r.method ? `${payoutMethodName(r.method)} · nothing usable yet` : "No details yet";
  const shown = to.recipient_type === "PHONE" ? to.receiver.replace(/^\+1(\d{3})(\d{3})(\d{4})$/, "+1 ($1) $2-$3") : to.recipient_type === "USER_HANDLE" ? `@${to.receiver}` : to.receiver;
  return `${payoutMethodName(r.method)} · ${shown}`;
}

/** Refunds in one batch that go to the same place: worth a second look before paying. */
export function sharedDestinations(rows: Array<{ id: string; method: string | null; handle: string | null }>): Set<string> {
  const by = new Map<string, string[]>();
  for (const r of rows) {
    const key = refundDestination(r).toLowerCase();
    by.set(key, [...(by.get(key) ?? []), r.id]);
  }
  return new Set([...by.values()].filter((ids) => ids.length > 1).flat());
}

/** "$312" or "$31.50" */
export const refundMoney = (cents: number) => formatMoney(cents, { whole: cents % 100 === 0 });
export const peopleCount = (n: number) => `${n} ${n === 1 ? "person" : "people"}`;

/* ------------------------------------------------------ what was confirmed */

export interface ConfirmedRefund {
  id: string;
  amountCents: number;
  method: RefundMethod;
  handle: string;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export const isRefundId = (v: unknown): v is string => typeof v === "string" && UUID_RE.test(v);

/** Read the list the confirm step posted back. Null = not a list we made (nothing is paid). */
export function parseConfirmed(raw: string | null | undefined): ConfirmedRefund[] | null {
  let j: unknown;
  try {
    j = JSON.parse(raw ?? "");
  } catch {
    return null;
  }
  if (!Array.isArray(j) || !j.length) return null;
  const out: ConfirmedRefund[] = [];
  for (const x of j as Array<Partial<ConfirmedRefund> | null>) {
    if (!x || !isRefundId(x.id) || !Number.isInteger(x.amountCents) || x.amountCents! <= 0 || (x.method !== "paypal" && x.method !== "venmo") || typeof x.handle !== "string" || !recipientFor(x.method, x.handle).ok) return null;
    out.push({ id: x.id, amountCents: x.amountCents!, method: x.method, handle: x.handle });
  }
  return new Set(out.map((x) => x.id)).size === out.length ? out : null;
}

/* ------------------------------------------------------------- typed input */

/** "$48", "48.5", "1,200.00" → cents. Anything else (including a zero, a minus or a stray letter) → null. */
export function parseRefundAmount(v: string | null | undefined): number | null {
  const t = (v ?? "").trim().replace(/^\$\s*/, "");
  if (!/^(\d+|\d{1,3}(,\d{3})+)(\.\d{1,2})?$/.test(t)) return null;
  const [whole, frac = ""] = t.replace(/,/g, "").split(".");
  const cents = Number(whole) * 100 + Number(frac.padEnd(2, "0"));
  return Number.isSafeInteger(cents) && cents > 0 ? cents : null;
}

/** "2026-12-28", "12/28/2026" or "12/28/26" → "2026-12-28". Undefined = not a real day. */
export function parseRefundDate(v: string | null | undefined): string | null | undefined {
  const t = (v ?? "").trim();
  if (!t) return null;
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(t);
  const us = /^(\d{1,2})\/(\d{1,2})\/(\d{4}|\d{2})$/.exec(t);
  if (!iso && !us) return undefined;
  const [y, m, d] = iso ? [+iso[1], +iso[2], +iso[3]] : [us![3].length === 2 ? 2000 + +us![3] : +us![3], +us![1], +us![2]];
  const day = new Date(Date.UTC(y, m - 1, d));
  if (y < 2020 || y > 2099 || day.getUTCMonth() !== m - 1 || day.getUTCDate() !== d) return undefined;
  return day.toISOString().slice(0, 10);
}

export interface NewRefund {
  name: string;
  amountCents: number;
  items: string | null;
  store: string | null;
  receivedOn: string | null;
  photoApprovedOn: string | null;
  method: RefundMethod | null;
  handle: string | null;
  externalId: string | null;
}

export type RefundFields = Record<"name" | "amount" | "items" | "store" | "receivedOn" | "photoApprovedOn" | "method" | "handle" | "externalId", string | null | undefined>;

/** One refund from typed fields (the form and each pasted row): the refund, or every problem with it. `today` is YYYY-MM-DD, Pacific. */
export function readRefund(f: RefundFields, today: string): { ok: true; refund: NewRefund } | { ok: false; errors: string[] } {
  const errors: string[] = [];
  const text = (v: string | null | undefined, max: number) => (v ?? "").replace(/\s+/g, " ").trim().slice(0, max) || null;
  const name = text(f.name, 120);
  if (!name) errors.push("No name.");
  const amountCents = parseRefundAmount(f.amount);
  if (amountCents === null) errors.push(f.amount?.trim() ? `"${f.amount.trim().slice(0, 40)}" is not an amount.` : "No amount.");
  else if (amountCents > REFUND_MAX_CENTS) errors.push(`${formatMoney(amountCents)} looks too high (the limit is ${refundMoney(REFUND_MAX_CENTS)}).`);
  const date = (v: string | null | undefined, what: string) => {
    const d = parseRefundDate(v);
    if (d === undefined) errors.push(`${what}: "${v!.trim().slice(0, 40)}" is not a date. Use 12/28/2026.`);
    else if (d && d > today) errors.push(`${what} is in the future.`);
    return d ?? null;
  };
  const receivedOn = date(f.receivedOn, "Date received");
  const photoApprovedOn = date(f.photoApprovedOn, "Photo approved");
  const details = judgeRefundDetails(f.method, f.handle);
  if (!details.ok) errors.push(details.error);
  if (errors.length || !details.ok) return { ok: false, errors };
  return { ok: true, refund: { name: name!, amountCents: amountCents!, items: text(f.items, 500), store: text(f.store, 200), receivedOn, photoApprovedOn, method: details.method, handle: details.handle, externalId: text(f.externalId, 300) } };
}

/* --------------------------------------------------------------- paste box */

export const REFUND_COLUMNS = ["Name", "Amount", "Items", "Store", "Date received", "Photo approved", "PayPal or Venmo", "Email, phone or @handle", "Email thread ID"] as const;
export const REFUND_PASTE_MAX_ROWS = 200;

/** Split pasted text into rows of cells: tabs if there are any (a sheet), commas if not. A cell can be wrapped in "quotes". */
function splitCells(text: string): Array<{ line: number; raw: string; cells: string[]; openQuote: boolean }> {
  const sep = text.includes("\t") ? "\t" : ",";
  return text
    .split(/\r\n|\n|\r/)
    .map((raw, i) => {
      const cells: string[] = [];
      let cell = "";
      let quoted = false;
      for (let k = 0; k < raw.length; k++) {
        const c = raw[k];
        if (quoted) {
          if (c === '"' && raw[k + 1] === '"') (cell += '"'), k++;
          else if (c === '"') quoted = false;
          else cell += c;
        } else if (c === '"' && !cell.trim()) (quoted = true), (cell = "");
        else if (c === sep) cells.push(cell.trim()), (cell = "");
        else cell += c;
      }
      cells.push(cell.trim());
      return { line: i + 1, raw, cells, openQuote: quoted };
    })
    .filter((r) => r.raw.trim());
}

export interface PastedRefunds {
  good: Array<{ line: number; raw: string; refund: NewRefund }>;
  bad: Array<{ line: number; raw: string; errors: string[] }>;
}

export function parseRefundPaste(text: string, today: string): PastedRefunds {
  const out: PastedRefunds = { good: [], bad: [] };
  const seen = new Map<string, number>();
  let rows = splitCells(text);
  // A header row copied along with the sheet is not a person.
  if (rows[0] && /^(customer )?name$/i.test(rows[0].cells[0]) && parseRefundAmount(rows[0].cells[1]) === null) rows = rows.slice(1);
  rows.forEach(({ line, raw, cells, openQuote }, i) => {
    const bad = (...errors: string[]) => void out.bad.push({ line, raw, errors });
    if (i >= REFUND_PASTE_MAX_ROWS) return bad(`Only ${REFUND_PASTE_MAX_ROWS} rows at a time. Paste this one next.`);
    if (openQuote) return bad('A quote (") is opened but never closed.');
    while (cells.length > REFUND_COLUMNS.length && !cells[cells.length - 1]) cells.pop();
    if (cells.length > REFUND_COLUMNS.length) return bad(`Too many columns (${cells.length}, not ${REFUND_COLUMNS.length}). If a cell has a comma in it, put it in "quotes" or paste from a sheet.`);
    if (cells.length < 2) return bad("Only one column. Separate the columns with tabs or commas.");
    const [name, amount, items, store, receivedOn, photoApprovedOn, method, handle, externalId] = cells;
    const r = readRefund({ name, amount, items, store, receivedOn, photoApprovedOn, method, handle, externalId }, today);
    if (!r.ok) return bad(...r.errors);
    const ext = r.refund.externalId;
    if (ext && seen.has(ext)) return bad(`Same email thread ID as row ${seen.get(ext)}.`);
    if (ext) seen.set(ext, line);
    out.good.push({ line, raw, refund: r.refund });
  });
  return out;
}
