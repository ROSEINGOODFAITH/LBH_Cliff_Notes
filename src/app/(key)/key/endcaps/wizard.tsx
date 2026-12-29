"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, useTransition, type CSSProperties, type ReactNode } from "react";
import { GuideIcon, type GuideIconName } from "@/components/key/guide-icons";
import { ENDCAP_DOORS, cityLabel, findEndcapStores, isEndcapStore } from "@/lib/key/endcap-doors";
import { checkVideoFile, instoreVideoPath, VIDEO_FILE_PROBLEM, videoContentType } from "@/lib/key/instore-upload";
import { ULTA_DOORS, searchUltaDoors, ultaDoor, type UltaDoor } from "@/lib/key/ulta-doors";
import { sendInStoreVideoAction, type SendInStoreResult } from "./actions";

/** The week's ad deal, as the Send step needs it (built on the server). Null after the week: no box to tick. */
export interface WizardDeal {
  chips: Array<{ icon: GuideIconName; text: string }>;
  /** The full terms, one line each: exactly the text saved with the request. */
  terms: string[];
  agreeLabel: string;
}

const ACCEPT = "video/mp4,video/quicktime,video/*,.mp4,.mov";
/** Files bigger than one part go up in parts, several at once, and a dropped part is retried on its own. */
const MULTIPART_FROM = 8 * 1024 * 1024;
const POST_LINK = /^(https?:\/\/)?([a-z0-9-]+\.)?(tiktok\.com|instagram\.com|facebook\.com|fb\.watch)\/.+/i;
const mb = (bytes: number) => (bytes >= 1024 * 1024 * 1024 ? `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB` : `${Math.max(0.1, bytes / 1024 / 1024).toFixed(bytes < 10 * 1024 * 1024 ? 1 : 0)} MB`);

const panel: CSSProperties = { background: "#ece6dc", borderRadius: 22, padding: 14 };
const hint: CSSProperties = { fontSize: 13, lineHeight: "18px", color: "#4f4840" };
const STEPS = ["Store", "Video", "Send"] as const;
type Step = 1 | 2 | 3;

/**
 * The endcap page's one guided path (David, Dec 28 2026): 1 pick your store, 2 add your video,
 * 3 agree and send, then an unmistakable "Got it" screen. Everything is on this one screen:
 * no switch to turn on, no hop to another page, no anchor to scroll to.
 *
 * Picking a store is local state, so one tap selects and moves on at once (the old "Film here"
 * was a link to a slow page with nothing to show the tap had landed). The video goes from the
 * phone straight to the private store while they carry on to step 3. The success screen is this
 * component's own state: a page refresh behind it (the counts on Home and here) cannot wipe it.
 */
export function EndcapWizard({ memberId, postId, initialLink, initialStoreNum, startAny, week, deal, used, max, bonus, askPayout }: { memberId: string; postId: string | null; initialLink?: string | null; initialStoreNum?: string | null; startAny?: boolean; week: boolean; deal: WizardDeal | null; used: number; max: number; bonus: string; /** They haven't chosen how to be paid: the "Got it" screen offers it (never required). */ askPayout?: boolean }) {
  const start = ultaDoor(initialStoreNum);
  const [picked, setPicked] = useState<UltaDoor | null>(start);
  const [step, setStep] = useState<Step>(start ? 2 : 1);
  const [any, setAny] = useState(!week || Boolean(startAny) || Boolean(start && !isEndcapStore(start.num)));
  const [query, setQuery] = useState("");
  const [showAll, setShowAll] = useState(false);
  const [video, setVideo] = useState<{ path: string; name: string; size: number } | null>(null);
  const [upload, setUpload] = useState<{ name: string; loaded: number; total: number; pct: number } | null>(null);
  const [uploadErr, setUploadErr] = useState<string | null>(null);
  const [link, setLink] = useState(initialLink ?? "");
  const [agreed, setAgreed] = useState(false);
  const [sendErr, setSendErr] = useState<string | null>(null);
  const [done, setDone] = useState<Extract<SendInStoreResult, { ok: true }> | null>(null);
  const [sending, startSend] = useTransition();
  const fileRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const topRef = useRef<HTMLElement>(null);
  const doneRef = useRef<HTMLDivElement>(null);
  const moved = useRef(false);

  // The upload code is fetched now, not when they pick the file, so the first byte leaves sooner.
  useEffect(() => {
    void import("@vercel/blob/client").catch(() => undefined);
  }, []);

  // A step change they made (never the first paint): bring the top of the step into view.
  useEffect(() => {
    if (!moved.current) return;
    topRef.current?.scrollIntoView({ block: "start", behavior: "smooth" });
  }, [step]);

  // Sent: the success screen takes the keyboard focus and is scrolled to the middle of the phone.
  useEffect(() => {
    if (!done) return;
    doneRef.current?.focus({ preventScroll: true });
    doneRef.current?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [done]);

  const go = (s: Step) => {
    moved.current = true;
    setStep(s);
  };

  const linkOk = POST_LINK.test(link.trim());
  const linkBad = Boolean(link.trim()) && !linkOk;
  const hasVideo = Boolean(video) || linkOk;
  const ready = Boolean(picked) && hasVideo && !upload && !linkBad && (!deal || agreed);

  const results = useMemo(() => {
    const q = query.trim();
    if (!any) return findEndcapStores(q, 100);
    if (!q) return [];
    // Any Ulta that carries us: endcap stores first.
    return searchUltaDoors(q, 8).map((d) => ({ ...d, city: cityLabel(d.city) })).sort((a, b) => Number(isEndcapStore(b.num)) - Number(isEndcapStore(a.num)));
  }, [query, any]);
  const shown = !any && !query.trim() && !showAll ? results.slice(0, 5) : results;
  const zip = query.trim();
  const zipNear = !any && /^\d{5}$/.test(zip) && results.length > 0 && !results.some((d) => d.zip === zip);

  function pick(d: UltaDoor) {
    setPicked({ ...d, city: cityLabel(d.city) });
    setSendErr(null);
    go(2);
  }

  async function onFile(file: File | undefined) {
    setUploadErr(null);
    if (!file) return;
    const check = checkVideoFile(file);
    if (!check.ok) {
      setUploadErr(VIDEO_FILE_PROBLEM[check.problem]);
      if (fileRef.current) fileRef.current.value = "";
      return;
    }
    const abort = new AbortController();
    abortRef.current = abort;
    setUpload({ name: file.name, loaded: 0, total: file.size, pct: 0 });
    // Keep the phone awake while it uploads (a locked screen stops the upload). Not every phone has it.
    let lock: { release: () => Promise<void> } | null = null;
    try {
      lock = (await (navigator as Navigator & { wakeLock?: { request: (t: "screen") => Promise<{ release: () => Promise<void> }> } }).wakeLock?.request("screen")) ?? null;
    } catch {
      lock = null;
    }
    try {
      const { upload: put } = await import("@vercel/blob/client");
      const blob = await put(instoreVideoPath(memberId, file.name), file, {
        access: "private",
        handleUploadUrl: "/key/upload/instore",
        contentType: videoContentType(file),
        multipart: file.size > MULTIPART_FROM,
        abortSignal: abort.signal,
        // The library reports progress on a short delay, so one last report can land AFTER the upload has ended.
        // Ignore it: it used to leave the screen on "Uploading…" with Send switched off for good.
        onUploadProgress: (p) => {
          if (abortRef.current !== abort) return;
          const total = p.total || file.size;
          setUpload({ name: file.name, loaded: Math.min(p.loaded, total), total, pct: Math.min(100, Math.round(p.percentage)) });
        },
      });
      abortRef.current = null;
      setVideo({ path: blob.pathname, name: file.name, size: file.size });
    } catch (e) {
      if (!abort.signal.aborted) {
        const msg = e instanceof Error ? e.message : "";
        // The blob client hides our route's reason behind "retrieve the client token": that means the upload couldn't start here.
        setUploadErr(/client token/i.test(msg) ? "Upload isn't working right now. Paste your post link instead." : "Upload didn't finish. Check your signal and pick the video again, or paste your post link.");
      }
      if (fileRef.current) fileRef.current.value = "";
    } finally {
      abortRef.current = null;
      setUpload(null);
      void lock?.release().catch(() => undefined);
    }
  }

  function send() {
    if (!ready || !picked || sending) return;
    setSendErr(null);
    const fd = new FormData();
    if (postId) fd.set("postId", postId);
    fd.set("storeNum", picked.num);
    if (video) fd.set("videoPath", video.path);
    if (linkOk) fd.set("postUrl", link.trim());
    if (agreed) fd.set("acceptTerms", "yes");
    startSend(async () => {
      try {
        const res = await sendInStoreVideoAction(fd);
        if (res.ok) setDone(res);
        else setSendErr(res.message);
      } catch {
        // No answer from the server: say so (it used to look like nothing happened).
        setSendErr("That didn't send. Check your signal and tap Send again.");
      }
    });
  }

  function again() {
    setDone(null);
    setPicked(null);
    setVideo(null);
    setLink("");
    setAgreed(false);
    setQuery("");
    setSendErr(null);
    setUploadErr(null);
    if (fileRef.current) fileRef.current.value = "";
    go(1);
  }

  /* ------------------------------------------------------------ sent */

  if (done) {
    const left = done.max - done.used;
    return (
      <section ref={topRef} id="send" aria-label="Video sent" style={{ scrollMarginTop: 12 }}>
        <div ref={doneRef} role="status" tabIndex={-1} className="flex flex-col items-center" style={{ gap: 12, padding: "28px 18px 20px", borderRadius: 22, background: "#0b0a09", color: "#f2e8d5", textAlign: "center", outline: "none", boxShadow: "inset 0 0 0 1.5px #c39a4c, 0 0 28px rgba(255,212,130,.3)" }}>
          <svg className="k-pop" width="96" height="96" viewBox="0 0 96 96" fill="none" aria-hidden="true" focusable="false">
            <circle cx="48" cy="48" r="44" fill="#e6c780" />
            <circle cx="48" cy="48" r="44" stroke="#f7e6b3" strokeWidth="2" />
            <path className="k-draw" d="M29 49.5 42.5 63 68 35" stroke="#0b0a09" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <h2 className="k-ser" style={{ margin: 0, fontSize: 38, lineHeight: "40px", color: "#f2e8d5" }}>
            Got it. <span className="k-it k-goldt">Your video is in.</span>
          </h2>
          {done.store && (
            <span className="flex items-center" style={{ gap: 6, fontSize: 15, fontWeight: 600 }}>
              <GuideIcon name="pin" size={18} />
              {done.store}
            </span>
          )}
          <span style={{ fontSize: 15, lineHeight: "21px", color: "#e6dccb" }}>{done.timing}</span>
          <span aria-label={`${done.used} of ${done.max} paid videos used`} className="flex flex-col items-center" style={{ gap: 6, marginTop: 4 }}>
            <span aria-hidden="true" className="flex" style={{ gap: 6 }}>
              {Array.from({ length: done.max }, (_, i) => (
                <span key={i} style={{ width: 28, height: 8, borderRadius: 9999, background: i < done.used ? "#e6c780" : "rgba(242,232,213,.2)" }} />
              ))}
            </span>
            <span style={{ fontSize: 14, fontWeight: 600, color: "#e6c780" }}>
              {done.used} of {done.max} paid videos used
            </span>
          </span>
          {askPayout && (
            <Link href="/key/payout" className="k-plain k-tap flex items-center" style={{ alignSelf: "stretch", gap: 12, minHeight: 56, marginTop: 6, padding: "8px 14px", borderRadius: 16, background: "#1c1915", boxShadow: "inset 0 0 0 1px #5a4a2c", fontSize: 15, fontWeight: 600, textAlign: "left", color: "#f2e8d5" }}>
              <span>How should we pay you?</span>
              <span style={{ marginLeft: "auto", color: "#e6c780", whiteSpace: "nowrap" }}>Choose →</span>
            </Link>
          )}
          {left > 0 ? (
            <button type="button" onClick={again} className="k-pill k-gold k-pill-gold k-tap" style={{ marginTop: 8 }}>
              Send another video
            </button>
          ) : (
            <span style={{ fontSize: 14, color: "#b3a998" }}>That&apos;s all {done.max}. Thank you.</span>
          )}
          <Link href="/key" className="k-plain k-u k-tap flex items-center justify-center" style={{ minHeight: 44, fontSize: 14, fontWeight: 600, color: "#e6c780" }}>
            Back to Home
          </Link>
        </div>
      </section>
    );
  }

  /* ------------------------------------------------- all spots used */

  if (used >= max) {
    return (
      <section id="send" aria-label="In-store videos" className="flex items-center" style={{ ...panel, gap: 12 }}>
        <GuideIcon name="check" size={26} plain strokeWidth={2} style={{ color: "#8a6420" }} />
        <span style={{ fontSize: 16, lineHeight: "22px", fontWeight: 600 }}>
          {max} of {max} paid videos used. That&apos;s all of them.
        </span>
      </section>
    );
  }

  /* ---------------------------------------------------------- wizard */

  const doneStore = step > 1 && picked;
  const videoLabel = video ? video.name : linkOk ? "Your post link" : null;

  return (
    <section ref={topRef} id="send" aria-label="Send your video" className="flex flex-col" style={{ ...panel, gap: 14, scrollMarginTop: 12 }}>
      {/* Where they are: 1 Store · 2 Video · 3 Send. A finished step can be tapped to go back to it. */}
      <ol aria-label="Steps" className="flex items-center" style={{ margin: 0, padding: 0, listStyle: "none", gap: 6 }}>
        {STEPS.map((name, i) => {
          const n = (i + 1) as Step;
          const state = n === step ? "now" : n < step ? "done" : "next";
          const canGo = n < step || (n === 2 && Boolean(picked)) || (n === 3 && Boolean(picked) && (hasVideo || Boolean(upload)));
          return (
            <li key={name} className="flex flex-1 items-center" style={{ gap: 6 }}>
              <button
                type="button"
                className="k-tap flex flex-1 items-center"
                aria-current={state === "now" ? "step" : undefined}
                aria-label={`Step ${n}: ${name}${state === "done" ? " (done)" : ""}`}
                disabled={!canGo || state === "now"}
                onClick={() => go(n)}
                style={{ gap: 8, minHeight: 48, padding: "0 10px 0 6px", border: 0, borderRadius: 9999, background: state === "now" ? "#0b0a09" : "transparent", color: state === "now" ? "#f2e8d5" : "#1a1714", fontSize: 14, fontWeight: 600, opacity: state === "next" && !canGo ? 0.55 : 1 }}
              >
                <span aria-hidden="true" className={`flex items-center justify-center${state === "next" ? "" : " k-gold"}`} style={{ flexShrink: 0, width: 30, height: 30, borderRadius: 9999, background: state === "next" ? "#cfc6b8" : undefined, color: "#1a1714", fontSize: 14, fontWeight: 700 }}>
                  {state === "done" ? <GuideIcon name="check" size={16} plain strokeWidth={2.5} /> : n}
                </span>
                {name}
              </button>
            </li>
          );
        })}
      </ol>

      {/* What is already chosen, one line each, with Change. */}
      {doneStore && (
        <Chosen icon="pin" title={`${picked.city}, ${picked.state}`} sub={`${picked.street} · ${picked.zip}`} badge={isEndcapStore(picked.num) ? "ENDCAP" : undefined} onChange={() => go(1)} />
      )}
      {step === 3 && videoLabel && !upload && <Chosen icon="camera" title={videoLabel} sub={video ? mb(video.size) : "We'll watch it on your post"} onChange={() => go(2)} />}

      {/* ------------------------------------------------ 1. store */}
      {step === 1 && (
        <div className="flex flex-col" style={{ gap: 10 }}>
          <h2 style={{ margin: 0, fontSize: 20, lineHeight: "26px", fontWeight: 600 }}>Pick your store</h2>
          {week && (
            <div role="group" aria-label="Which stores" className="grid grid-cols-2" style={{ gap: 6, padding: 4, borderRadius: 9999, background: "#d9d2c7" }}>
              {[
                { on: !any, label: `Endcap stores · ${ENDCAP_DOORS.length}`, set: false },
                { on: any, label: `Any Ulta · ${ULTA_DOORS.length}`, set: true },
              ].map((o) => (
                <button key={o.label} type="button" aria-pressed={o.on} className="k-tap" onClick={() => { setAny(o.set); setShowAll(false); }} style={{ minHeight: 44, border: 0, borderRadius: 9999, background: o.on ? "#0b0a09" : "transparent", color: o.on ? "#e6c780" : "#3a342d", fontSize: 14, fontWeight: 600 }}>
                  {o.label}
                </button>
              ))}
            </div>
          )}
          <label className="k-sr" htmlFor="store-q">
            City, state or ZIP
          </label>
          <input id="store-q" className="k-input" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="City, state or ZIP" inputMode="search" autoComplete="off" autoCorrect="off" spellCheck={false} enterKeyHint="search" aria-describedby="store-hint" style={{ fontSize: 16, height: 52 }} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); if (results.length === 1) pick(results[0]); else (e.target as HTMLInputElement).blur(); } }} />
          <span id="store-hint" aria-live="polite" style={hint}>
            {any
              ? !query.trim()
                ? "Type where you are. Any Ulta that carries us counts."
                : !results.length
                  ? "No Ulta with Laurel Bath House matches that. Try a city, a state or a ZIP."
                  : "Tap your store."
              : !results.length
                ? "No endcap store matches that. Try Any Ulta."
                : zipNear
                  ? "No endcap in that ZIP. Closest ones:"
                  : "Tap your store."}
          </span>
          <ul aria-label="Stores" className="flex flex-col" style={{ margin: 0, padding: 0, listStyle: "none", gap: 8 }}>
            {shown.map((d) => (
              <li key={d.num}>
                <button type="button" onClick={() => pick(d)} className="k-tap flex items-center" style={{ width: "100%", minHeight: 64, gap: 10, padding: "10px 12px 10px 14px", border: "1px solid #b9ae9e", borderRadius: 16, background: "#f5f1ea", color: "#1a1714", textAlign: "left" }}>
                  <span className="flex flex-1 flex-col" style={{ gap: 2, minWidth: 0 }}>
                    <span style={{ fontSize: 16, fontWeight: 600 }}>
                      {d.city}, {d.state}
                      {any && isEndcapStore(d.num) && <span className="k-gold" style={{ marginLeft: 8, padding: "2px 7px", borderRadius: 9999, fontSize: 10, fontWeight: 700, letterSpacing: ".06em", verticalAlign: "middle" }}>ENDCAP</span>}
                    </span>
                    <span style={{ fontSize: 13, lineHeight: "17px", color: "#4f4840", overflowWrap: "anywhere" }}>
                      {d.street} · {d.zip}
                    </span>
                  </span>
                  <GuideIcon name="chevron" size={16} plain strokeWidth={2} style={{ color: "#8a6420" }} />
                </button>
              </li>
            ))}
          </ul>
          {shown.length < results.length && (
            <button type="button" className="k-tap k-link" onClick={() => setShowAll(true)} style={{ alignSelf: "center" }}>
              Show all {results.length} endcap stores
            </button>
          )}
          {week && !any && (
            <span className="flex items-center" style={{ ...hint, gap: 8 }}>
              <span aria-hidden="true">☎</span> Call the store before you go. Some endcaps go up late.
            </span>
          )}
        </div>
      )}

      {/* ------------------------------------------------ 2. video */}
      {step === 2 && (
        <div className="flex flex-col" style={{ gap: 10 }}>
          <h2 style={{ margin: 0, fontSize: 20, lineHeight: "26px", fontWeight: 600 }}>Add your video</h2>
          {upload ? (
            <UploadProgress upload={upload} onCancel={() => abortRef.current?.abort()} />
          ) : video ? (
            <div className="flex items-center" style={{ gap: 10, minHeight: 64, padding: "8px 8px 8px 14px", borderRadius: 16, background: "#f5f1ea", border: "1.5px solid #8a6420" }}>
              <span aria-hidden="true" className="k-gold flex items-center justify-center" style={{ flexShrink: 0, width: 32, height: 32, borderRadius: 9999, color: "#1a1714" }}>
                <GuideIcon name="check" size={18} plain strokeWidth={2.5} />
              </span>
              <span className="flex flex-1 flex-col" style={{ gap: 2, minWidth: 0 }}>
                <span style={{ fontSize: 15, fontWeight: 600, overflowWrap: "anywhere" }}>Uploaded</span>
                <span style={{ ...hint, overflowWrap: "anywhere" }}>
                  {video.name} · {mb(video.size)}
                </span>
              </span>
              <button type="button" className="k-tap" onClick={() => { setVideo(null); if (fileRef.current) fileRef.current.value = ""; }} style={{ flexShrink: 0, height: 44, padding: "0 12px", border: "1px solid #b9ae9e", borderRadius: 9999, background: "none", fontSize: 13, fontWeight: 600 }}>
                Remove
              </button>
            </div>
          ) : (
            <label className="k-tap flex flex-col items-center justify-center" style={{ gap: 8, minHeight: 132, padding: 14, border: "2px dashed #8a6420", borderRadius: 18, background: "#f5f1ea", color: "#1a1714", textAlign: "center" }}>
              <span aria-hidden="true" className="k-gold flex items-center justify-center" style={{ width: 52, height: 52, borderRadius: 9999, color: "#1a1714" }}>
                <GuideIcon name="upload" size={26} plain strokeWidth={2} />
              </span>
              <span style={{ fontSize: 17, fontWeight: 600 }}>Upload your video</span>
              <span style={hint}>.mp4 or .mov, up to 1 GB</span>
              <input ref={fileRef} type="file" accept={ACCEPT} className="k-sr" onChange={(e) => void onFile(e.target.files?.[0])} />
            </label>
          )}
          {uploadErr && (
            <span role="alert" style={{ fontSize: 14, lineHeight: "19px", color: "#9a3412" }}>
              {uploadErr}
            </span>
          )}

          {(
            <details open={Boolean(link) || undefined}>
              <summary className="k-tap flex items-center" style={{ gap: 6, minHeight: 48, fontSize: 14, fontWeight: 600, color: "#8a6420" }}>
                <GuideIcon name="link" size={16} plain />
                <span className="flex-1">Posted it already? Paste the link</span>
                <GuideIcon name="chevron" size={12} plain strokeWidth={2} />
              </summary>
              <div className="flex flex-col" style={{ gap: 6 }}>
                <label className="k-sr" htmlFor="post-link">
                  Your TikTok or Instagram post link
                </label>
                <input id="post-link" className="k-input" value={link} onChange={(e) => setLink(e.target.value)} placeholder="TikTok or Instagram link" inputMode="url" autoCapitalize="none" autoCorrect="off" spellCheck={false} style={{ fontSize: 16, height: 52 }} aria-invalid={linkBad || undefined} />
                {linkBad && (
                  <span role="alert" style={{ fontSize: 13, color: "#9a3412" }}>
                    That doesn&apos;t look like a TikTok or Instagram post link.
                  </span>
                )}
              </div>
            </details>
          )}

          <button type="button" className="k-pill k-tap" disabled={!(hasVideo || upload) || linkBad} onClick={() => go(3)}>
            {upload ? "Next (it keeps uploading)" : "Next"}
          </button>
          {!hasVideo && !upload && <span style={hint}>Upload the video, or paste your post link.</span>}
        </div>
      )}

      {/* ------------------------------------------------- 3. send */}
      {step === 3 && (
        <div className="flex flex-col" style={{ gap: 12 }}>
          <h2 style={{ margin: 0, fontSize: 20, lineHeight: "26px", fontWeight: 600 }}>{deal ? "Agree and send" : "Send it in"}</h2>
          {upload && <UploadProgress upload={upload} onCancel={() => abortRef.current?.abort()} compact />}
          {uploadErr && (
            <span role="alert" style={{ fontSize: 14, lineHeight: "19px", color: "#9a3412" }}>
              {uploadErr}
            </span>
          )}
          {deal && (
            <>
              <ul aria-label="The deal" className="grid grid-cols-2" style={{ margin: 0, padding: 0, listStyle: "none", gap: 8 }}>
                {deal.chips.map((c) => (
                  <li key={c.text} className="flex items-center" style={{ gap: 8, minHeight: 56, padding: "8px 10px", borderRadius: 14, background: "#f5f1ea", fontSize: 13, lineHeight: "17px", fontWeight: 600, color: "#1a1714" }}>
                    <GuideIcon name={c.icon} size={22} plain style={{ color: "#8a6420" }} />
                    {c.text}
                  </li>
                ))}
              </ul>
              <details style={{ borderRadius: 14, background: "#f5f1ea" }}>
                <summary className="k-tap flex items-center" style={{ gap: 8, minHeight: 48, padding: "0 14px", fontSize: 14, fontWeight: 600, color: "#8a6420" }}>
                  <span className="flex-1">Read the full deal</span>
                  <GuideIcon name="chevron" size={12} plain strokeWidth={2} />
                </summary>
                <ol style={{ margin: 0, padding: "0 14px 14px 32px", display: "flex", flexDirection: "column", gap: 6 }}>
                  {deal.terms.map((t) => (
                    <li key={t} style={{ fontSize: 14, lineHeight: "20px", color: "#3a342d" }}>
                      {t}
                    </li>
                  ))}
                </ol>
              </details>
              {/* One big row: anywhere on it ticks the box. The words can't be selected (no Copy / Look Up menu on a tap). */}
              <label className="k-tap flex items-center" style={{ gap: 14, minHeight: 68, padding: "12px 14px", borderRadius: 16, border: `2px solid ${agreed ? "#8a6420" : "#1a1714"}`, background: agreed ? "#f5ecd6" : "#f5f1ea" }}>
                <input type="checkbox" className="k-sr" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
                <span aria-hidden="true" className={`flex items-center justify-center${agreed ? " k-gold" : ""}`} style={{ flexShrink: 0, width: 32, height: 32, borderRadius: 9, border: agreed ? 0 : "2px solid #1a1714", background: agreed ? undefined : "#fff", color: "#1a1714" }}>
                  {agreed && <GuideIcon name="check" size={22} plain strokeWidth={3} />}
                </span>
                <span style={{ fontSize: 15, lineHeight: "20px", fontWeight: 600, color: "#1a1714" }}>{deal.agreeLabel}</span>
              </label>
            </>
          )}
          <button type="button" className="k-pill k-tap" disabled={!ready || sending} aria-busy={sending || undefined} onClick={send}>
            {sending ? "Sending…" : upload ? `Uploading… ${upload.pct}%` : `Send for approval · ${bonus}`}
          </button>
          {!sending && !ready && <span style={hint}>{upload ? "Almost there. Send lights up when the upload ends." : !hasVideo ? "Add your video first." : linkBad ? "Check your post link." : deal && !agreed ? "Tick the box to agree." : ""}</span>}
          {sendErr && (
            <span role="alert" style={{ padding: "10px 12px", borderRadius: 12, background: "#f3e2d8", fontSize: 14, lineHeight: "19px", fontWeight: 600, color: "#9a3412" }}>
              {sendErr}
            </span>
          )}
        </div>
      )}
    </section>
  );
}

/** A finished step, one line: icon, what was chosen, Change. */
function Chosen({ icon, title, sub, badge, onChange }: { icon: GuideIconName; title: string; sub?: string; badge?: string; onChange: () => void }) {
  return (
    <div className="flex items-center" style={{ gap: 10, minHeight: 56, padding: "8px 8px 8px 12px", borderRadius: 16, background: "#0b0a09", color: "#f2e8d5" }}>
      <GuideIcon name={icon} size={22} />
      <span className="flex flex-1 flex-col" style={{ gap: 2, minWidth: 0 }}>
        <span style={{ fontSize: 15, fontWeight: 600, overflowWrap: "anywhere" }}>
          {title}
          {badge && <span style={{ marginLeft: 8, fontSize: 11, fontWeight: 700, letterSpacing: ".06em", color: "#e6c780" }}>{badge}</span>}
        </span>
        {sub && <span style={{ fontSize: 12, lineHeight: "16px", color: "#b3a998", overflowWrap: "anywhere" }}>{sub}</span>}
      </span>
      <button type="button" className="k-tap" onClick={onChange} style={{ flexShrink: 0, height: 44, padding: "0 12px", border: "1px solid #5c5346", borderRadius: 9999, background: "none", color: "#e6c780", fontSize: 13, fontWeight: 600 }}>
        Change
      </button>
    </div>
  );
}

/** The upload as a bar: percent, MB sent of the total, and "Keep this page open". */
function UploadProgress({ upload, onCancel, compact }: { upload: { name: string; loaded: number; total: number; pct: number }; onCancel: () => void; compact?: boolean }): ReactNode {
  return (
    <div className="flex flex-col" style={{ gap: 8, padding: compact ? "10px 12px" : "14px 14px 10px", borderRadius: 16, background: "#0b0a09", color: "#f2e8d5" }}>
      <div className="flex items-baseline justify-between" style={{ gap: 10 }}>
        <span style={{ fontSize: compact ? 14 : 16, fontWeight: 600 }}>Uploading…</span>
        <span className="k-ser k-goldt" style={{ fontSize: compact ? 22 : 34, lineHeight: compact ? "24px" : "34px", fontVariantNumeric: "tabular-nums" }}>{upload.pct}%</span>
      </div>
      <div role="progressbar" aria-label="Video upload" aria-valuemin={0} aria-valuemax={100} aria-valuenow={upload.pct} className="k-bar k-bar-dark" style={{ height: 10 }}>
        <div className="k-gold" style={{ width: `${Math.max(2, upload.pct)}%`, height: "100%", borderRadius: 9999, transition: "width .3s ease" }} />
      </div>
      <div className="flex items-center justify-between" style={{ gap: 10, fontSize: 13, color: "#b3a998" }}>
        <span style={{ fontVariantNumeric: "tabular-nums" }}>
          {mb(upload.loaded)} of {mb(upload.total)}
        </span>
        <span style={{ fontWeight: 600, color: "#e6c780" }}>Keep this page open</span>
      </div>
      {!compact && (
        <button type="button" className="k-tap" onClick={onCancel} style={{ alignSelf: "flex-start", minHeight: 44, padding: 0, border: 0, background: "none", color: "#b3a998", fontSize: 13, fontWeight: 600, textDecoration: "underline", textUnderlineOffset: 3 }}>
          Cancel upload
        </button>
      )}
    </div>
  );
}
