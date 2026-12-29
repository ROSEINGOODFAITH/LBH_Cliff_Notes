"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useTransition } from "react";
import { IconBag, IconCheck, IconMail, IconPhone } from "@/components/key/key-icons";
import { savePayoutAction, type SavePayoutResult } from "./actions";

type Method = "paypal" | "venmo" | "store_credit";

/**
 * The payout page's one form: three big choices, one box, Save, then a clear "You're set" screen.
 * The success screen is this component's own state, so a refresh behind it cannot wipe it.
 * Every rule is the server's (savePayoutAction → judgePayoutChoice); this only shows the right box.
 */
export function PayoutForm({ start, current, paypalHandle, venmoHandle, suggestedEmail, cash, credit, pct, back }: { start: Method | null; current: { method: Method; handle: string | null } | null; paypalHandle: string | null; venmoHandle: string | null; suggestedEmail: string | null; cash: string; credit: string; pct: number; back: { href: string; label: string } }) {
  const [method, setMethod] = useState<Method | null>(start);
  // One box per cash method, so switching between them never carries an email into the Venmo box.
  const [paypal, setPaypal] = useState(paypalHandle ?? suggestedEmail ?? "");
  const [venmo, setVenmo] = useState(venmoHandle ?? "");
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState<Extract<SavePayoutResult, { ok: true }> | null>(null);
  const [saving, startSave] = useTransition();
  const doneRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (done) doneRef.current?.focus({ preventScroll: true });
  }, [done]);

  if (done) {
    return (
      <div ref={doneRef} role="status" tabIndex={-1} className="flex flex-col items-center" style={{ gap: 12, padding: "28px 18px 20px", borderRadius: 22, background: "#0b0a09", color: "#f2e8d5", textAlign: "center", outline: "none", boxShadow: "inset 0 0 0 1.5px #c39a4c, 0 0 28px rgba(255,212,130,.3)" }}>
        <svg className="k-pop" width="96" height="96" viewBox="0 0 96 96" fill="none" aria-hidden="true" focusable="false">
          <circle cx="48" cy="48" r="44" fill="#e6c780" />
          <circle cx="48" cy="48" r="44" stroke="#f7e6b3" strokeWidth="2" />
          <path className="k-draw" d="M29 49.5 42.5 63 68 35" stroke="#0b0a09" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        <h2 className="k-ser" style={{ margin: 0, fontSize: 38, lineHeight: "40px", color: "#f2e8d5" }}>
          Saved. <span className="k-it k-goldt">You&apos;re set.</span>
        </h2>
        <span style={{ fontSize: 16, lineHeight: "22px", fontWeight: 600, overflowWrap: "anywhere" }}>
          {done.name}
          {done.to ? ` · ${done.to}` : ""}
        </span>
        <span style={{ fontSize: 15, lineHeight: "21px", color: "#e6dccb" }}>{done.method === "store_credit" ? `Every payout comes as store credit, worth ${pct}% more.` : `Every payout goes to your ${done.name}.`}</span>
        <Link href={back.href} className="k-pill k-gold k-pill-gold k-tap" style={{ marginTop: 8 }}>
          {back.label}
        </Link>
        <button type="button" onClick={() => setDone(null)} className="k-tap flex items-center justify-center" style={{ minHeight: 44, border: 0, background: "none", fontSize: 14, fontWeight: 600, color: "#e6c780", textDecoration: "underline", textUnderlineOffset: 3 }}>
          Change it
        </button>
      </div>
    );
  }

  const opts: Array<{ id: Method; name: string; note: string; worth: string; icon: React.ReactNode }> = [
    { id: "paypal", name: "PayPal", note: "Cash, to your email", worth: cash, icon: <IconMail label="PayPal" quiet size={24} tone="current" /> },
    { id: "venmo", name: "Venmo", note: "Cash, to your Venmo", worth: cash, icon: <IconPhone label="Venmo" quiet size={24} tone="current" /> },
    { id: "store_credit", name: "Store credit", note: `+${pct}% more than cash`, worth: credit, icon: <IconBag label="Store credit" quiet size={24} tone="current" /> },
  ];
  const value = method === "paypal" ? paypal : method === "venmo" ? venmo : "";
  const ready = method === "store_credit" || (method !== null && value.trim().length > 0);

  function save() {
    if (!method || saving) return;
    setErr(null);
    const fd = new FormData();
    fd.set("payoutMethod", method);
    if (method !== "store_credit") fd.set("payoutHandle", value.trim());
    startSave(async () => {
      try {
        const res = await savePayoutAction(fd);
        if (res.ok) setDone(res);
        else setErr(res.message);
      } catch {
        setErr("That didn't save. Check your connection and tap Save again.");
      }
    });
  }

  return (
    <form
      className="flex flex-col"
      style={{ gap: 12 }}
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      {current && (
        <p role="status" style={{ margin: 0, padding: "10px 14px", borderRadius: 14, background: "#f3e2d8", fontSize: 14, lineHeight: "20px", fontWeight: 600, color: "#1a1714", overflowWrap: "anywhere" }}>
          You&apos;re set to {opts.find((o) => o.id === current.method)?.name}
          {current.method !== "store_credit" && current.handle ? ` · ${current.handle}` : ""}.
        </p>
      )}
      <div role="radiogroup" aria-label="How you get paid" className="flex flex-col" style={{ gap: 10 }}>
        {opts.map((o) => (
          <label key={o.id} style={{ display: "block" }}>
            <input
              className="k-sr"
              type="radio"
              name="payoutMethod"
              value={o.id}
              checked={method === o.id}
              onChange={() => {
                setMethod(o.id);
                setErr(null);
              }}
            />
            <span className="p-opt k-tap">
              <span className="p-disc">{o.icon}</span>
              <span className="flex flex-col" style={{ gap: 2, minWidth: 0 }}>
                <span className="p-name">{o.name}</span>
                <span className="p-note">{o.note}</span>
              </span>
              <span className="p-worth">{o.worth}</span>
              <span className="p-tick">
                <IconCheck label="Picked" quiet size={16} tone="current" strokeWidth={2.5} />
              </span>
            </span>
          </label>
        ))}
      </div>
      <span style={{ fontSize: 13, lineHeight: "18px", color: "#4f4840" }}>What one {cash} video is worth each way.</span>

      {method === "paypal" && (
        <label className="p-field">
          Your PayPal email
          <input className="k-input" type="email" inputMode="email" autoComplete="email" autoCapitalize="none" autoCorrect="off" spellCheck={false} placeholder="you@email.com" value={paypal} onChange={(e) => setPaypal(e.target.value)} maxLength={200} />
        </label>
      )}
      {method === "venmo" && (
        <label className="p-field">
          Your Venmo phone or @handle
          <input className="k-input" type="text" autoCapitalize="none" autoCorrect="off" spellCheck={false} placeholder="@yourname or 555 123 4567" value={venmo} onChange={(e) => setVenmo(e.target.value)} maxLength={200} />
        </label>
      )}
      {method === "store_credit" && (
        <span style={{ fontSize: 14, lineHeight: "20px", color: "#4f4840", overflowWrap: "anywhere" }}>Credit goes to {suggestedEmail ?? "your account email"}. Spend it at laurelbathhouse.com.</span>
      )}

      {err && (
        <p role="alert" className="p-err">
          {err}
        </p>
      )}

      <button type="submit" className="k-pill k-gold k-pill-gold k-tap" disabled={!ready || saving} aria-busy={saving}>
        {saving ? "Saving…" : method ? "Save" : "Pick one"}
      </button>
    </form>
  );
}
