"use client";

import { useActionState } from "react";
import { answerAdRightsAction } from "./ad-rights-actions";

export interface AdRightsOffer {
  id: string;
  status: string;
  price: string;
  months: number;
  postNumber: number;
  terms: string[];
  hasFile: boolean;
  fileNote: string | null;
  until: string | null;
}

/** One offer on My posts: the price, the terms in plain words, a file link, yes or no. */
export function AdRightsCard({ offer: o }: { offer: AdRightsOffer }) {
  const [state, act, busy] = useActionState(answerAdRightsAction, null);
  const open = o.status === "offered";
  const needsFile = open || (o.status === "accepted" && !o.hasFile);
  return (
    <section aria-labelledby={`ar-${o.id}`} className="p-list flex flex-col" style={{ padding: "16px 16px 18px", gap: 12 }}>
      <h2 id={`ar-${o.id}`} className="k-ser" style={{ fontSize: 26, lineHeight: "30px" }}>
        {open ? `${o.price} to run post ${o.postNumber} as an ad.` : `Ad rights · Post ${o.postNumber}`}
      </h2>
      {o.status === "bought" && <p style={{ fontSize: 14 }}>{o.price} added to your earnings. We can run it until {o.until}.</p>}
      {o.status === "accepted" && o.hasFile && <p style={{ fontSize: 14 }}>You said yes. We&apos;re checking the file, then {o.price} joins your earnings.</p>}
      {o.status === "accepted" && !o.hasFile && <p style={{ fontSize: 14 }}>We need a new file: {o.fileNote}</p>}
      <details open={open}>
        <summary style={{ minHeight: 44, display: "flex", alignItems: "center", fontSize: 14, fontWeight: 600, cursor: "pointer" }}>What you agree to</summary>
        <ul style={{ margin: 0, paddingLeft: 18, listStyle: "disc", fontSize: 14, lineHeight: "20px" }}>
          {o.terms.map((t) => (
            <li key={t} style={{ paddingBottom: 6 }}>{t}</li>
          ))}
        </ul>
      </details>
      {needsFile && (
        <form action={act} className="flex flex-col" style={{ gap: 12 }}>
          <input type="hidden" name="offerId" value={o.id} />
          <label className="flex flex-col" style={{ gap: 6, fontSize: 14, fontWeight: 600 }}>
            Link to the video file
            <input name="file" type="url" inputMode="url" placeholder="https://" maxLength={1000} required style={{ height: 48, padding: "0 14px", border: "1px solid #a89e8f", borderRadius: 14, background: "#fff", color: "#1a1714", fontSize: 16, fontWeight: 400 }} />
            <span className="k-mute" style={{ fontSize: 13, fontWeight: 400 }}>Google Drive, Dropbox or iCloud. No TikTok watermark, and set it so anyone with the link can open it.</span>
          </label>
          {open && (
            <label className="flex" style={{ gap: 10, minHeight: 44, alignItems: "center", fontSize: 14 }}>
              <input name="agree" type="checkbox" value="yes" required style={{ width: 22, height: 22, flexShrink: 0 }} />
              I agree to the terms above.
            </label>
          )}
          <button type="submit" name="answer" value="yes" disabled={busy} className="k-pill k-gold k-pill-gold">{open ? `Accept ${o.price}` : "Send new file"}</button>
        </form>
      )}
      {open && (
        <form action={act}>
          <input type="hidden" name="offerId" value={o.id} />
          <button type="submit" name="answer" value="no" disabled={busy} className="p-btn">No thanks</button>
        </form>
      )}
      {state && !state.ok && <p role="alert" style={{ fontSize: 14, fontWeight: 600, color: "#9a3412" }}>{state.message}</p>}
    </section>
  );
}
