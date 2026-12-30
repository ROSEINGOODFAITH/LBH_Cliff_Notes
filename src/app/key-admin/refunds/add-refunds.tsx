"use client";

import { useActionState, useState, type ReactNode } from "react";
import { addRefundAction, pasteRefundsAction, type AddOneState, type PasteState } from "./actions";

const COLS = { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))", gap: 12 } as const;

/** Starts open on an empty list, and stays as the reader left it when the list fills up underneath. */
export function AddBox({ startOpen, children }: { startOpen: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(startOpen);
  return (
    <details className="a-card" open={open} onToggle={(e) => { if (e.target === e.currentTarget) setOpen(e.currentTarget.open); }}>
      <summary style={{ cursor: "pointer", fontSize: 15, fontWeight: 600, color: "#e6c780" }}>Add refunds ▾</summary>
      {children}
    </details>
  );
}

/** One refund, typed in. A mistake keeps what was typed. */
export function AddOneRefund({ formKey }: { formKey: string }) {
  const [state, action, pending] = useActionState<AddOneState | null, FormData>(addRefundAction, null);
  const v = state?.fields ?? {};
  const field = (name: keyof typeof v, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <label className="a-label">
      {label}
      <input className="a-input a-input-sm" name={name} defaultValue={v[name] ?? ""} autoComplete="off" {...props} />
    </label>
  );
  return (
    <form action={action} key={JSON.stringify([state?.formKey, v])} className="flex flex-col" style={{ gap: 14 }}>
      <input type="hidden" name="formKey" value={state?.formKey ?? formKey} />
      <div style={COLS}>
        {field("name", "Name", { required: true })}
        {field("amount", "Refund amount", { required: true, inputMode: "decimal", placeholder: "48.50" })}
        {field("items", "What they bought")}
        {field("store", "Ulta store")}
        {field("receivedOn", "Date received", { type: "date" })}
        {field("photoApprovedOn", "Photo approved on", { type: "date" })}
        <label className="a-label">
          PayPal or Venmo
          <select className="a-input a-input-sm" name="method" defaultValue={v.method ?? ""}>
            <option value="">Don&apos;t know yet</option>
            <option value="paypal">PayPal</option>
            <option value="venmo">Venmo</option>
          </select>
        </label>
        {field("handle", "PayPal email, or Venmo phone / @handle", { autoCapitalize: "none" })}
        {field("externalId", "Email thread ID (optional)", { autoCapitalize: "none" })}
      </div>
      <span className="a-dim" style={{ fontSize: 12 }}>The amount is paid exactly as typed. No photo date or no payment details = it waits.</span>
      {state && (
        <div role="status" className={state.ok ? "a-gold" : "a-warn"} style={{ fontSize: 14 }}>
          {state.message} {state.errors.join(" ")}
        </div>
      )}
      <div><button type="submit" className="a-btn a-btn-gold a-btn-lg" disabled={pending}>{pending ? "Adding…" : "Add this refund"}</button></div>
    </form>
  );
}

const NOTE = { already: "Already on the list: will be skipped", already_removed: "Was removed before: will be skipped. Put it back from “Removed”.", lookalike: "Same name and amount as another one. Is it a second refund?" } as const;

/** Several refunds at once: paste, look, then add. */
export function PasteRefunds({ columns }: { columns: readonly string[] }) {
  const [state, action, pending] = useActionState<PasteState | null, FormData>(pasteRefundsAction, null);
  const p = state?.preview ?? null;
  const adding = p ? p.rows.filter((r) => r.note !== "already" && r.note !== "already_removed").length : 0;
  const problems = p && p.bad.length > 0 && (
    <div className="flex flex-col" style={{ gap: 8 }}>
      <b className="a-warn" style={{ fontSize: 14 }}>{p.bad.length} {p.bad.length === 1 ? "row needs" : "rows need"} fixing</b>
      {p.bad.map((b) => (
        <div key={b.line} style={{ fontSize: 13, overflowWrap: "anywhere" }}>
          <span className="a-warn">Row {b.line}: {b.errors.join(" ")}</span>
          <div className="a-dim" style={{ fontSize: 12 }}>{b.raw}</div>
        </div>
      ))}
    </div>
  );
  if (state?.step === "preview" && p)
    return (
      <form action={action} className="flex flex-col" style={{ gap: 14 }}>
        <input type="hidden" name="formKey" value={state.formKey} />
        <input type="hidden" name="text" value={state.text} />
        <b style={{ fontSize: 15 }}>{adding ? `${adding} will be added` : "Nothing to add"}</b>
        {p.rows.map((r) => (
          <div key={r.line} className="a-line" style={{ paddingTop: 10, fontSize: 14, overflowWrap: "anywhere" }}>
            <b>{r.refund.name}</b> · ${(r.refund.amountCents / 100).toFixed(2)} · {r.refund.method ? `${r.refund.method === "paypal" ? "PayPal" : "Venmo"} ${r.refund.handle ?? "(no details yet)"}` : "no payment details yet"}
            <div className="a-mute" style={{ fontSize: 12 }}>{[r.refund.items, r.refund.store, r.refund.receivedOn && `received ${r.refund.receivedOn}`, r.refund.photoApprovedOn ? `photo approved ${r.refund.photoApprovedOn}` : "photo not approved yet"].filter(Boolean).join(" · ")}</div>
            <div className={r.note ? "a-warn" : r.ready ? "a-gold" : "a-dim"} style={{ fontSize: 12 }}>{r.note ? NOTE[r.note] : r.ready ? "Goes to Ready" : "Goes to Waiting"}</div>
          </div>
        ))}
        {problems}
        <div className="flex flex-wrap" style={{ gap: 10 }}>
          {adding > 0 && <button type="submit" name="op" value="add" className="a-btn a-btn-gold a-btn-lg" disabled={pending}>{pending ? "Adding…" : `Add ${adding} to the list`}</button>}
          <button type="submit" name="op" value="back" className="a-btn a-btn-lg" disabled={pending}>Back to the box</button>
        </div>
      </form>
    );
  return (
    <form action={action} className="flex flex-col" style={{ gap: 12 }}>
      <div className="a-mute" style={{ fontSize: 13, lineHeight: "20px" }}>
        One person per row, columns in this order:
        <ol style={{ margin: "6px 0 0", paddingLeft: 22, columns: "200px 3", listStyle: "decimal" }}>
          {columns.map((c) => <li key={c}>{c}</li>)}
        </ol>
      </div>
      <span className="a-dim" style={{ fontSize: 12 }}>Copy straight from a sheet, or use commas (put a cell that has a comma in it in &quot;quotes&quot;). Only the name and amount are a must. Leave a cell empty if you don&apos;t have it yet.</span>
      <textarea key={state?.formKey ?? "new"} name="text" className="a-input" rows={6} defaultValue={state?.text ?? ""} aria-label="Refund rows" placeholder={'Sample Person, 48.50, "Hand wash, candle", Ulta Springfield, 12/28/2026, 12/29/2026, PayPal, sample@example.com, thread-123'} />
      {state?.message && <div role="status" style={{ fontSize: 14 }}>{state.message}</div>}
      {problems}
      <div><button type="submit" name="op" value="preview" className="a-btn a-btn-gold a-btn-lg" disabled={pending}>{pending ? "Checking…" : "Check these rows"}</button></div>
    </form>
  );
}
