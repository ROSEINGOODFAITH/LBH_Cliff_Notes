"use client";

import Link from "next/link";
import { useActionState, useMemo, useRef, useState, type ReactNode } from "react";
import { Countdown } from "@/components/key/countdown";
import { ENDCAP_HOOKS, ENDCAP_MUST_HAVES, isEndcapStore } from "@/lib/key/endcap-doors";
import { checkVideoFile, instoreVideoPath, VIDEO_FILE_PROBLEM, videoContentType } from "@/lib/key/instore-upload";
import { searchUltaDoors, ultaDoor, type UltaDoor } from "@/lib/key/ulta-doors";
import { requestInStoreVideoAction, type InStoreFormState } from "./instore-actions";

/** The endcap week, as the step needs it (built on the server from inStoreOffer). Null after the week. */
export interface InStoreWeek {
  endsAt: string;
  serverNow: number;
  endsLabel: string;
  /** "Our ads use your own link, so you also earn 15% on every sale from your ad." */
  adLinkLine: string;
  /** "We approve or decline it within 24 hours. Paid 1 day after we approve it." */
  timing: string;
  /** The ad terms, one short line each (the same text saved with the request), ending with the two in-store rules. */
  terms: string[];
}

export interface InStoreView {
  /** The latest video: none = none sent · requested = with LBH · approved = bonus earned · declined = can send another */
  status: "none" | "requested" | "approved" | "declined";
  store: string | null;
  postNumber: number | null;
  /** Set when their most recent video was declined (newer than any live one). */
  declineReason: string | null;
  money: "pending" | "ready" | "paid" | null;
  /** Paid-video spots used (approved + waiting) out of `max` (5). They can send more until used = max. */
  used: number;
  max: number;
}

const card = { background: "#ece6dc", borderRadius: 20, padding: 14 } as const;
const ACCEPT = "video/mp4,video/quicktime,video/*,.mp4,.mov";
const small = { fontSize: 13, lineHeight: "18px", color: "#3a342d" } as const;

/**
 * Submit screen: "Filmed inside Ulta". A switch; turned on, the creator picks
 * their store from the list of Ulta stores that carry Laurel Bath House
 * (search by city, state or ZIP) and sends the video in for the bonus. Up to
 * `view.max` (5) paid videos per creator: it shows where their latest one
 * stands and "2 of 5 paid videos used", and keeps the form until all are used.
 * `icon`, `findStore` and `finePrint` are rendered on the server and passed in.
 */
export function InStoreVideo({ postId, postNumber, postHasLink, memberId, initialStore, startOpen, week, view, bonus, perVideo, usedLine, adNote, answerWithin, icon, findStore, finePrint }: { postId: string; postNumber: number; postHasLink: boolean; memberId: string; initialStore?: string | null; startOpen?: boolean; week: InStoreWeek | null; view: InStoreView; bonus: string; perVideo: string; usedLine: string; adNote: string; answerWithin: string; icon: ReactNode; findStore: ReactNode; finePrint: ReactNode }) {
  const [state, action, pending] = useActionState<InStoreFormState | null, FormData>(requestInStoreVideoAction, null);
  const start = ultaDoor(initialStore);
  const [on, setOn] = useState(Boolean(start) || Boolean(startOpen));
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<UltaDoor | null>(start);
  const [agreed, setAgreed] = useState(false);
  const [video, setVideo] = useState<{ path: string; name: string } | null>(null);
  const [upload, setUpload] = useState<{ pct: number } | null>(null);
  const [uploadErr, setUploadErr] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const hasVideo = postHasLink || Boolean(video);
  const ready = Boolean(picked) && hasVideo && (!week || agreed) && !upload;

  async function onFile(file: File | undefined) {
    setUploadErr(null);
    if (!file) return;
    const check = checkVideoFile(file);
    if (!check.ok) {
      setUploadErr(VIDEO_FILE_PROBLEM[check.problem]);
      if (fileRef.current) fileRef.current.value = "";
      return;
    }
    setUpload({ pct: 0 });
    try {
      const { upload: put } = await import("@vercel/blob/client");
      const blob = await put(instoreVideoPath(memberId, file.name), file, {
        access: "private",
        handleUploadUrl: "/key/upload/instore",
        contentType: videoContentType(file),
        multipart: file.size > 20 * 1024 * 1024,
        onUploadProgress: (p) => setUpload({ pct: Math.round(p.percentage) }),
      });
      setVideo({ path: blob.pathname, name: file.name });
    } catch (e) {
      const msg = e instanceof Error ? e.message : "";
      // The blob client hides our route's reason behind "retrieve the client token": that means the upload couldn't start here.
      const plain = /client token/i.test(msg) ? "Upload isn't working right now. Paste your post link instead." : null;
      setUploadErr(plain ?? "Upload didn't work. Try again, or paste your post link.");
      if (fileRef.current) fileRef.current.value = "";
    } finally {
      setUpload(null);
    }
  }
  const results = useMemo(() => (picked ? [] : searchUltaDoors(query, 6)), [query, picked]);
  const elsewhere = view.postNumber && view.postNumber !== postNumber ? ` · Post ${view.postNumber}` : "";

  const live = view.status === "requested" || view.status === "approved";
  const full = view.used >= view.max;
  /** Where their latest live video stands, and how many of their paid videos are used. */
  const latest = live ? (
    <div className="flex flex-1 flex-col" style={{ gap: 3, minWidth: 0 }}>
      <span className="k-cap k-cap-b" style={{ color: "#8a6420" }}>
        Latest in-store video{elsewhere}
      </span>
      <span style={{ fontSize: 16, lineHeight: "21px", fontWeight: 600 }}>{view.status === "approved" ? `Approved. ${bonus} is yours.` : "Sent for approval."}</span>
      <span style={small}>
        {view.status === "approved"
          ? view.money === "paid"
            ? "Paid."
            : view.money === "ready"
              ? "Ready. It goes out with your next payout."
              : "Pending. It goes out with your next payout."
          : `Paid only once Laurel Bath House approves it. We answer ${answerWithin}.`}
      </span>
      {view.store && <span style={{ ...small, color: "#4f4840" }}>{view.store}</span>}
      <span style={{ ...small, fontWeight: 600 }}>{usedLine}</span>
    </div>
  ) : null;

  if (full) {
    return (
      <section id="instore" aria-label="In-store video" className="flex" style={{ ...card, gap: 12, alignItems: "center" }}>
        {icon}
        {latest ?? (
          <div className="flex flex-1 flex-col" style={{ gap: 3, minWidth: 0 }}>
            <span style={{ fontSize: 16, lineHeight: "21px", fontWeight: 600 }}>{usedLine}.</span>
          </div>
        )}
      </section>
    );
  }

  return (
    <section id="instore" aria-label="In-store video" className="flex flex-col" style={{ ...card, gap: 12 }}>
      <div className="flex items-center" style={{ gap: 12 }}>
        {icon}
        <div className="flex flex-1 flex-col" style={{ gap: 2, minWidth: 0 }}>
          <span id="instore-label" style={{ fontSize: 16, lineHeight: "21px", fontWeight: 600 }}>
            {view.used > 0 ? "Send another video filmed inside Ulta" : "Filmed inside Ulta"}
          </span>
          <span style={small}>{perVideo}{adNote && ` ${adNote}`}</span>
          {week && <span style={{ ...small, fontWeight: 600 }}>{week.adLinkLine}</span>}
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

      {week && (
        <div className="flex flex-wrap items-center justify-between" style={{ gap: 10, padding: "10px 12px", borderRadius: 14, background: "#0b0a09", color: "#f2e8d5" }}>
          <span className="flex flex-col" style={{ gap: 2 }}>
            <span className="k-cap" style={{ color: "#e6c780" }}>Endcap week ends in</span>
            <span style={{ fontSize: 12, color: "#b3a998" }}>{week.endsLabel}</span>
          </span>
          <Countdown endsAt={week.endsAt} serverNow={week.serverNow} dark />
          <Link href="/key/endcaps" className="k-plain k-u flex items-center" style={{ minHeight: 44, fontSize: 14, fontWeight: 600, color: "#e6c780" }}>
            Find an endcap store →
          </Link>
        </div>
      )}

      {latest && <div className="flex" style={{ padding: "10px 12px", borderRadius: 12, background: "#f5f1ea" }}>{latest}</div>}

      {view.declineReason && (
        <p role="status" style={{ margin: 0, padding: "10px 12px", borderRadius: 12, background: "#f3e2d8", ...small }}>
          <b>Not approved, so not paid.</b> {view.declineReason} You can send another.
        </p>
      )}

      {on && (
        <form action={action} className="flex flex-col" style={{ gap: 10 }}>
          <input type="hidden" name="postId" value={postId} />
          <input type="hidden" name="storeNum" value={picked?.num ?? ""} />
          <input type="hidden" name="videoPath" value={video?.path ?? ""} />
          {picked ? (
            <div className="flex items-center justify-between" style={{ gap: 10, minHeight: 56, padding: "8px 8px 8px 14px", borderRadius: 14, background: "#0b0a09", color: "#f2e8d5" }}>
              <span className="flex flex-col" style={{ gap: 2, minWidth: 0 }}>
                <span style={{ fontSize: 15, fontWeight: 600 }}>
                  {picked.city}, {picked.state}
                  {isEndcapStore(picked.num) && <span style={{ marginLeft: 8, fontSize: 11, fontWeight: 600, color: "#e6c780" }}>ENDCAP</span>}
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
                        {isEndcapStore(d.num) && <span style={{ marginLeft: 8, fontSize: 11, fontWeight: 600, color: "#8a6420" }}>ENDCAP</span>}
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
          {week && (
            <div className="flex flex-col" style={{ gap: 6, padding: "12px 14px", borderRadius: 14, background: "#f5f1ea" }}>
              <span className="k-cap k-label">What to film</span>
              <span style={{ fontSize: 14, lineHeight: "20px", fontWeight: 600 }}>You, talking about Laurel Bath House, inside the store. Three must-haves:</span>
              <ol style={{ margin: 0, padding: "0 0 0 18px", display: "flex", flexDirection: "column", gap: 4 }}>
                {ENDCAP_MUST_HAVES.map((t) => (
                  <li key={t} style={{ fontSize: 14, lineHeight: "20px" }}>
                    {t}
                  </li>
                ))}
              </ol>
              <span style={{ fontSize: 14, lineHeight: "20px", fontWeight: 600, marginTop: 4, color: "#1a1714" }}>Hook ideas</span>
              <ul style={{ margin: 0, padding: "0 0 0 18px", display: "flex", flexDirection: "column", gap: 4 }}>
                {ENDCAP_HOOKS.map((h) => (
                  <li key={h} style={{ fontSize: 14, lineHeight: "20px", color: "#3a342d" }}>
                    &ldquo;{h}&rdquo;
                  </li>
                ))}
              </ul>
              <span style={{ fontSize: 13, lineHeight: "18px", color: "#4f4840" }}>Or use any hook you think grabs people. The rest is up to you.</span>
            </div>
          )}
          <div className="flex flex-col" style={{ gap: 6 }}>
            <span className="k-cap k-label">Your video</span>
            {postHasLink && <span style={small}>{week ? "Your post link is in. Adding the video file too is best. If we approve it, we'll send you a partnership ad request." : "Your post link is in. You can add the video file too."}</span>}
            {video ? (
              <div className="flex items-center justify-between" style={{ gap: 10, minHeight: 52, padding: "6px 8px 6px 14px", borderRadius: 14, background: "#f5f1ea" }}>
                <span style={{ ...small, fontWeight: 600, overflowWrap: "anywhere" }}>✓ {video.name}</span>
                <button
                  type="button"
                  onClick={() => {
                    setVideo(null);
                    if (fileRef.current) fileRef.current.value = "";
                  }}
                  style={{ flexShrink: 0, height: 44, padding: "0 12px", border: "1px solid #b9ae9e", borderRadius: 9999, background: "none", fontSize: 13, fontWeight: 600, cursor: "pointer" }}
                >
                  Remove
                </button>
              </div>
            ) : (
              <label className="flex items-center justify-center" style={{ minHeight: 52, padding: "8px 14px", border: "1px dashed #8a6420", borderRadius: 14, background: "#f5f1ea", fontSize: 15, fontWeight: 600, color: "#1a1714", cursor: upload ? "progress" : "pointer" }}>
                {upload ? `Uploading… ${upload.pct}%` : postHasLink ? "Add the video file (best)" : "Upload your video"}
                <input ref={fileRef} type="file" accept={ACCEPT} className="k-sr" disabled={Boolean(upload)} onChange={(e) => void onFile(e.target.files?.[0])} />
              </label>
            )}
            {!video && <span style={small}>{postHasLink ? ".mp4 or .mov, up to 1 GB." : "Upload the file (best), or paste your live post link above. .mp4 or .mov, up to 1 GB."}</span>}
            {uploadErr && (
              <span role="alert" style={{ fontSize: 13, color: "#9a3412" }}>
                {uploadErr}
              </span>
            )}
          </div>

          {week && (
            <div className="flex flex-col" style={{ gap: 8, padding: "12px 14px", borderRadius: 14, background: "#f5f1ea" }}>
              <span className="k-cap k-label">The ad deal</span>
              <ul className="flex flex-col" style={{ margin: 0, padding: "0 0 0 18px", gap: 4 }}>
                {week.terms.map((t) => (
                  <li key={t} style={small}>
                    {t}
                  </li>
                ))}
              </ul>
              <span style={{ ...small, color: "#4f4840" }}>{week.timing}</span>
              <label className="flex items-start" style={{ gap: 10, minHeight: 44, paddingTop: 4, cursor: "pointer" }}>
                <input type="checkbox" name="acceptTerms" value="yes" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} required style={{ width: 22, height: 22, flexShrink: 0, marginTop: 1, accentColor: "#8a6420" }} />
                <span style={{ fontSize: 14, lineHeight: "20px", fontWeight: 600, color: "#1a1714" }}>I agree. Laurel Bath House can run my video as an ad.</span>
              </label>
            </div>
          )}

          <button type="submit" className="k-pill" disabled={pending || !ready}>
            {pending ? "Sending…" : upload ? "Uploading…" : "Send for approval"}
          </button>
          {!pending && !ready && !upload && <span style={{ ...small, color: "#4f4840" }}>{!picked ? "Pick your store." : !hasVideo ? "Upload your video or paste your post link." : week && !agreed ? "Tick the box to agree." : ""}</span>}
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
