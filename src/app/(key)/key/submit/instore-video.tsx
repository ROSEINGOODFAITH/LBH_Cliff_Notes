"use client";

import { useActionState, useMemo, useState, type ReactNode } from "react";
import { searchUltaDoors, ultaDoor, type UltaDoor } from "@/lib/key/ulta-doors";
import { requestInStoreVideoAction, type InStoreFormState } from "./instore-actions";

export interface InStoreView {
  /** none = can send one · requested = with LBH · approved = bonus earned · declined = can send another */
  status: "none" | "requested" | "approved" | "declined";
  store: string | null;
  postNumber: number | null;
  declineReason: string | null;
  money: "pending" | "ready" | "paid" | null;
}

const card = { background: "#ece6dc", borderRadius: 20, padding: 14 } as const;
const small = { fontSize: 13, lineHeight: "18px", color: "#3a342d" } as const;

/**
 * Submit screen: "Filmed inside Ulta". A switch; turned on, the creator picks
 * their store from the list of Ulta stores that carry Laurel Bath House
 * (search by city, state or ZIP) and sends the post in for the bonus. Once
 * sent it shows where the request stands. `icon`, `findStore` and `finePrint`
 * are rendered on the server and passed in.
 */
export function InStoreVideo({ postId, postNumber, postHasLink, view, bonus, adNote, approveDays, icon, findStore, finePrint }: { postId: string; postNumber: number; postHasLink: boolean; view: InStoreView; bonus: string; adNote: string; approveDays: number; icon: ReactNode; findStore: ReactNode; finePrint: ReactNode }) {
  const [state, action, pending] = useActionState<InStoreFormState | null, FormData>(requestInStoreVideoAction, null);
  const [on, setOn] = useState(false);
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<UltaDoor | null>(null);
  const results = useMemo(() => (picked ? [] : searchUltaDoors(query, 6)), [query, picked]);
  const elsewhere = view.postNumber && view.postNumber !== postNumber ? ` · Post ${view.postNumber}` : "";

  if (view.status === "requested" || view.status === "approved") {
    const approved = view.status === "approved";
    return (
      <section id="instore" aria-label="In-store video" className="flex" style={{ ...card, gap: 12, alignItems: "center" }}>
        {icon}
        <div className="flex flex-1 flex-col" style={{ gap: 3, minWidth: 0 }}>
          <span className="k-cap k-cap-b" style={{ color: "#8a6420" }}>
            In-store video{elsewhere}
          </span>
          <span style={{ fontSize: 16, lineHeight: "21px", fontWeight: 600 }}>{approved ? `Approved. ${bonus} is yours.` : "Sent for approval."}</span>
          <span style={small}>
            {approved
              ? view.money === "paid"
                ? "Paid."
                : view.money === "ready"
                  ? "Ready. It goes out with your next payout."
                  : "Pending. It goes out with your next payout."
              : `Paid only once Laurel Bath House approves it. We answer within ${approveDays} days.`}
          </span>
          {view.store && <span style={{ ...small, color: "#4f4840" }}>{view.store}</span>}
        </div>
      </section>
    );
  }

  return (
    <section id="instore" aria-label="In-store video" className="flex flex-col" style={{ ...card, gap: 12 }}>
      <div className="flex items-center" style={{ gap: 12 }}>
        {icon}
        <div className="flex flex-1 flex-col" style={{ gap: 2, minWidth: 0 }}>
          <span id="instore-label" style={{ fontSize: 16, lineHeight: "21px", fontWeight: 600 }}>
            Filmed inside Ulta
          </span>
          <span style={small}>{bonus} per approved video. Only approved videos are paid.{adNote && ` ${adNote}`}</span>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={on}
          aria-labelledby="instore-label"
          onClick={() => setOn((v) => !v)}
          style={{ position: "relative", flexShrink: 0, width: 60, height: 44, padding: 0, border: 0, background: "none", cursor: "pointer" }}
        >
          <span className={on ? "k-gold" : ""} style={{ position: "absolute", left: 2, top: 6, width: 56, height: 32, borderRadius: 9999, background: on ? undefined : "#b9ae9e", transition: "background .15s ease" }} />
          <span style={{ position: "absolute", top: 10, left: on ? 30 : 6, width: 24, height: 24, borderRadius: 9999, background: on ? "#0b0a09" : "#f5f1ea", transition: "left .15s ease" }} />
        </button>
      </div>

      {view.status === "declined" && (
        <p role="status" style={{ margin: 0, padding: "10px 12px", borderRadius: 12, background: "#f3e2d8", ...small }}>
          <b>Not approved, so not paid.</b> {view.declineReason} You can send another.
        </p>
      )}

      {on && (
        <form action={action} className="flex flex-col" style={{ gap: 10 }}>
          <input type="hidden" name="postId" value={postId} />
          <input type="hidden" name="storeNum" value={picked?.num ?? ""} />
          {picked ? (
            <div className="flex items-center justify-between" style={{ gap: 10, minHeight: 56, padding: "8px 8px 8px 14px", borderRadius: 14, background: "#0b0a09", color: "#f2e8d5" }}>
              <span className="flex flex-col" style={{ gap: 2, minWidth: 0 }}>
                <span style={{ fontSize: 15, fontWeight: 600 }}>
                  {picked.city}, {picked.state}
                </span>
                <span style={{ fontSize: 12, lineHeight: "16px", color: "#b3a998", overflowWrap: "anywhere" }}>
                  {picked.street} · {picked.zip}
                </span>
              </span>
              <button
                type="button"
                onClick={() => {
                  setPicked(null);
                  setQuery("");
                }}
                style={{ flexShrink: 0, height: 44, padding: "0 12px", border: "1px solid #5c5346", borderRadius: 9999, background: "none", color: "#e6c780", fontSize: 13, fontWeight: 600, cursor: "pointer" }}
              >
                Change
              </button>
            </div>
          ) : (
            <div className="flex flex-col" style={{ gap: 6 }}>
              <label className="k-cap k-label" htmlFor="instore-store">
                Your Ulta store
              </label>
              <input
                id="instore-store"
                className="k-input"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="City, state or ZIP"
                autoComplete="off"
                autoCorrect="off"
                spellCheck={false}
                enterKeyHint="search"
                aria-describedby="instore-hint"
                style={{ fontSize: 16 }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    if (results[0]) setPicked(results[0]);
                  }
                }}
              />
              <ul id="instore-results" aria-label="Matching Ulta stores" className="flex flex-col" style={{ margin: 0, padding: 0, listStyle: "none", gap: 6 }}>
                {results.map((d) => (
                  <li key={d.num}>
                    <button type="button" onClick={() => setPicked(ultaDoor(d.num))} className="flex flex-col" style={{ width: "100%", minHeight: 52, gap: 2, padding: "8px 14px", border: "1px solid #b9ae9e", borderRadius: 14, background: "#f5f1ea", color: "#1a1714", textAlign: "left", cursor: "pointer" }}>
                      <span style={{ fontSize: 15, fontWeight: 600 }}>
                        {d.city}, {d.state}
                      </span>
                      <span style={{ fontSize: 12, lineHeight: "16px", color: "#4f4840", overflowWrap: "anywhere" }}>
                        {d.street} · {d.zip}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
              <span id="instore-hint" aria-live="polite" style={{ ...small, color: "#4f4840" }}>
                {query.trim() && !results.length ? "No Laurel Bath House Ulta store matches that. Try a city, a state or a ZIP." : ""}
              </span>
            </div>
          )}
          {!postHasLink && <span style={small}>Paste your post link above first.</span>}
          <button type="submit" className="k-pill" disabled={pending || !picked || !postHasLink}>
            {pending ? "Sending…" : "Send for approval"}
          </button>
          {state && !state.ok && (
            <span role="alert" style={{ fontSize: 13, color: "#9a3412" }}>
              {state.message}
            </span>
          )}
        </form>
      )}

      {on && (
        <div className="flex flex-col" style={{ borderTop: "1px solid #cfc6b8" }}>
          {findStore}
          {finePrint}
        </div>
      )}
    </section>
  );
}
