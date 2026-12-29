"use client";

import { useActionState } from "react";
import { CopyButton } from "@/components/key/key-client";
import { makePassLinksAction, type PassLinksState } from "./actions";

/** Paste emails → links, copyable one by one, all at once, or as a CSV (email,link). */
export function PassLinksForm() {
  const [state, action, pending] = useActionState<PassLinksState | null, FormData>(makePassLinksAction, null);
  const csv = state?.csv ?? "";
  const csvHref = csv ? `data:text/csv;charset=utf-8,${encodeURIComponent(csv)}` : null;
  return (
    <div className="flex flex-col" style={{ gap: 18 }}>
      <form action={action} className="a-card flex flex-col" style={{ gap: 12, padding: "18px 20px" }}>
        <label htmlFor="pass-emails" style={{ fontSize: 14, fontWeight: 600 }}>
          Emails, one per line
        </label>
        <textarea id="pass-emails" name="emails" className="a-input" rows={8} required placeholder={"name@example.com\nsomeone@example.com"} autoCapitalize="none" autoCorrect="off" spellCheck={false} style={{ height: "auto", minHeight: 180, padding: 12, fontSize: 15, fontFamily: "ui-monospace, monospace" }} />
        <button type="submit" className="a-btn a-btn-gold a-btn-lg" disabled={pending} style={{ alignSelf: "flex-start" }}>
          {pending ? "Making links…" : "Make links"}
        </button>
        <span className="a-dim" style={{ fontSize: 12 }}>
          Makes links only. Nothing is emailed and nothing is saved. Each link only works for the person who can sign in to that email.
        </span>
      </form>

      {state && (
        <div role="status" className="a-card flex flex-col" style={{ gap: 12, padding: "18px 20px" }}>
          <span style={{ fontSize: 14, fontWeight: 600 }} className={state.ok ? "a-gold" : "a-warn"}>
            {state.message}
          </span>
          {state.bad.length > 0 && <span className="a-warn" style={{ fontSize: 13, overflowWrap: "anywhere" }}>Skipped (not emails): {state.bad.join(", ")}</span>}
          {state.rows.length > 0 && (
            <>
              <div className="flex flex-wrap" style={{ gap: 10 }}>
                <CopyButton text={csv} label="Copy all (CSV)" className="a-btn a-btn-lg" />
                {csvHref && (
                  <a href={csvHref} download="endcap-pass-links.csv" className="a-btn a-btn-lg">
                    Download CSV
                  </a>
                )}
              </div>
              <ul className="flex flex-col" style={{ margin: 0, padding: 0, listStyle: "none", gap: 8 }}>
                {state.rows.map((r) => (
                  <li key={r.email} className="flex flex-wrap items-center" style={{ gap: "6px 12px", padding: "10px 0", borderTop: "1px solid rgba(230,199,128,.15)" }}>
                    <b style={{ fontSize: 14, flex: "0 1 240px", overflowWrap: "anywhere" }}>{r.email}</b>
                    <span className="a-mute" style={{ fontSize: 12, flex: "1 1 320px", minWidth: 0, overflowWrap: "anywhere", fontFamily: "ui-monospace, monospace" }}>
                      {r.link}
                    </span>
                    <CopyButton text={r.link} label="Copy" className="a-btn" />
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}
    </div>
  );
}
