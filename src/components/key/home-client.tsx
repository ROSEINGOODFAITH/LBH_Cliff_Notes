"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ReceiptLinkPanel, type ReceiptLinkInfo } from "./receipt-link";
import { IconBanknote, IconBottle, IconCamera, IconCheck, IconChevron, IconClock, IconCoin, IconGift, IconHourglass, IconKey, IconLink, IconPlus, IconPot, IconReceipt, IconShare, type IconProps } from "./key-icons";

/** Home dashboard pieces that need a tap handler: the two big tiles, the quick actions and the Start here strip. */

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    window.prompt("Copy this:", text);
    return false;
  }
}

/**
 * Share the link: the phone's share sheet when there is one, else copy it.
 * "none" = they closed the sheet (or nothing worked).
 */
async function shareLink(link: string, code: string | null): Promise<"shared" | "copied" | "none"> {
  if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
    try {
      await navigator.share({ url: link, text: code ? `Use my code ${code} at Laurel Bath House` : undefined });
      return "shared";
    } catch (e) {
      if ((e as { name?: string } | null)?.name === "AbortError") return "none";
      // Share failed for another reason (not allowed here): fall back to copying.
    }
  }
  return (await copyText(link)) ? "copied" : "none";
}

const ROW_ICONS = { link: IconLink, receipt: IconReceipt, bottle: IconBottle, hourglass: IconHourglass, clock: IconClock, banknote: IconBanknote, pot: IconPot, gift: IconGift } satisfies Record<string, (p: IconProps) => React.ReactNode>;

export interface HomeRow {
  icon: keyof typeof ROW_ICONS;
  label: string;
  value: string;
}

function Rows({ rows }: { rows: HomeRow[] }) {
  return (
    <>
      {rows.map((r) => {
        const Icon = ROW_ICONS[r.icon];
        return (
          <div key={r.label} className="h-row">
            <Icon label={r.label} quiet size={20} />
            <span>{r.label}</span>
            <span className="h-val">{r.value}</span>
          </div>
        );
      })}
    </>
  );
}

/** Big serif number that steps down in size so long amounts still fit a half-width tile. */
function numSize(text: string): { fontSize: number; lineHeight: string } {
  const len = text.length;
  if (len <= 4) return { fontSize: 54, lineHeight: "54px" };
  if (len <= 6) return { fontSize: 42, lineHeight: "54px" };
  if (len <= 9) return { fontSize: 32, lineHeight: "54px" };
  // "$12,345.67": money shows exact cents, so the longest amounts step down once more.
  return { fontSize: 26, lineHeight: "54px" };
}

/**
 * Two tiles side by side: Bottles Sold this quarter, and money earned.
 * Tapping a tile opens its breakdown underneath, full width; tapping again closes it.
 */
export function HomeTiles({
  metric,
  periods = true,
  bottles,
  earned,
  onTheWay,
  bottleRows,
  earnedRows,
}: {
  metric: string;
  /** Show "this quarter" / "all time" under the labels. Off while everything is still zero. */
  periods?: boolean;
  bottles: string;
  earned: string;
  onTheWay: string | null;
  bottleRows: HomeRow[];
  earnedRows: HomeRow[];
}) {
  const [open, setOpen] = useState<"bottles" | "earned" | null>(null);
  const toggle = (which: "bottles" | "earned") => setOpen((cur) => (cur === which ? null : which));
  return (
    <div className="grid grid-cols-2" style={{ gap: 10 }}>
      <button type="button" id="h-bottles" className={`h-tile ${periods ? "" : "h-tile-sm"}`} aria-expanded={open === "bottles"} aria-controls="h-panel-bottles" onClick={() => toggle("bottles")}>
        <IconBottle label={metric} size={28} />
        <IconChevron label="More" quiet size={16} tone="current" className="h-chev" style={{ color: "#8f8576" }} />
        <span className="h-num" style={numSize(bottles)}>
          {bottles}
        </span>
        <span className="h-what" aria-hidden="true">
          Bottles
        </span>
        {periods && <span className="k-cap h-when">this quarter</span>}
      </button>
      <button type="button" id="h-earned" className={`h-tile ${periods ? "" : "h-tile-sm"}`} aria-expanded={open === "earned"} aria-controls="h-panel-earned" onClick={() => toggle("earned")}>
        <IconCoin label="Earned" size={28} />
        <IconChevron label="More" quiet size={16} tone="current" className="h-chev" style={{ color: "#8f8576" }} />
        <span className="h-num k-goldt" style={numSize(earned)}>
          {earned}
        </span>
        <span className="h-what" aria-hidden="true">
          Earned
        </span>
        {periods && <span className="k-cap h-when">all time</span>}
        {onTheWay && (
          <span className="h-way">
            <IconClock label="On the way" size={14} />
            <b>{onTheWay}</b>
            <span aria-hidden="true">on the way</span>
          </span>
        )}
      </button>
      <div id="h-panel-bottles" role="region" aria-label={`${metric} this quarter`} hidden={open !== "bottles"} className="h-panel" style={{ gridColumn: "1 / -1" }}>
        <Rows rows={bottleRows} />
        <Link href="/key/posts" id="h-posts" className="h-go" style={{ borderTop: "1px solid #2a2622", color: "#e6c780" }}>See my posts<IconChevron label="Open" quiet size={18} tone="current" style={{ transform: "rotate(-90deg)" }} /></Link>
      </div>
      <div id="h-panel-earned" role="region" aria-label="Earned" hidden={open !== "earned"} className="h-panel" style={{ gridColumn: "1 / -1" }}>
        <Rows rows={earnedRows} />
      </div>
    </div>
  );
}

/**
 * "Ulta receipt": one tap copies the receipt link (laurelbathhouse.com/r/word)
 * and opens a small sheet with the link, its QR code and a line to post.
 */
export function ReceiptAction({ info }: { info: ReceiptLinkInfo }) {
  const [done, setDone] = useState(false);
  const sheet = useRef<HTMLDialogElement>(null);
  return (
    <>
      <button
        type="button"
        id="h-receipt"
        className="h-act"
        aria-haspopup="dialog"
        onClick={async () => {
          sheet.current?.showModal();
          if (await copyText(info.link)) {
            setDone(true);
            setTimeout(() => setDone(false), 1800);
          }
        }}
      >
        <span className="h-orb">{done ? <IconCheck label="Copied" quiet size={24} /> : <IconReceipt label="Ulta receipt link" quiet size={24} />}</span>
        <span aria-live="polite">{done ? "Copied" : "Ulta receipt"}</span>
      </button>
      <dialog
        ref={sheet}
        className="h-sheet"
        aria-labelledby="h-sheet-title"
        onClick={(e) => {
          // A tap on the dimmed backdrop closes it.
          if (e.target === sheet.current) sheet.current?.close();
        }}
      >
        <div className="h-sheet-body">
          <div className="flex items-start justify-between" style={{ gap: 12 }}>
            <span className="flex flex-col" style={{ gap: 2 }}>
              <h2 id="h-sheet-title" className="k-ser" style={{ fontSize: 30, lineHeight: "32px", color: "#1a1714" }}>
                Receipt <span className="k-it">link.</span>
              </h2>
              <span style={{ fontSize: 14, lineHeight: "20px", color: "#4f4840" }}>{done ? "Copied. " : ""}Bought it at Ulta? They snap the receipt, get a free mini, you earn.</span>
            </span>
            <button type="button" className="h-sheet-x" onClick={() => sheet.current?.close()}>
              <span aria-hidden="true">×</span>
              <span className="k-sr">Close</span>
            </button>
          </div>
          <ReceiptLinkPanel info={info} qrId="h-receipt-qr" />
        </div>
      </dialog>
    </>
  );
}

/**
 * Round buttons with one-word labels: Copy link, Post, Ulta receipt, Invite (with Keys left as a badge).
 * `inviteBonus` is set only while the invite bonus is on: the amount ("$50") shows as a second gold
 * badge on the other side of the orb (the full sentence is read to screen readers).
 */
export function QuickActions({ link, keys, inviteBonus, receipt, invitePaused = false }: { link: string | null; keys: number; inviteBonus?: { label: string; line: string } | null; receipt?: ReceiptLinkInfo | null; /** Paused member: no Invite action (the pause note above says why). */ invitePaused?: boolean }) {
  const [done, setDone] = useState(false);
  return (
    <div className="flex justify-around" style={{ gap: 4 }}>
      {link ? (
        <button
          type="button"
          id="h-copy"
          className="h-act"
          onClick={async () => {
            if (await copyText(link)) {
              setDone(true);
              setTimeout(() => setDone(false), 1800);
            }
          }}
        >
          <span className="h-orb">{done ? <IconCheck label="Copied" quiet size={24} /> : <IconLink label="Your link" quiet size={24} />}</span>
          <span aria-live="polite">{done ? "Copied" : "Copy link"}</span>
        </button>
      ) : (
        <Link href="/key/card" id="h-copy" className="h-act">
          <span className="h-orb">
            <IconLink label="Your link" quiet size={24} />
          </span>
          My link
        </Link>
      )}
      <Link href="/key/submit" id="h-post" className="h-act">
        <span className="h-orb">
          <IconPlus label="Add your post" quiet size={24} />
        </span>
        Post
      </Link>
      {receipt && <ReceiptAction info={receipt} />}
      {!invitePaused && (
      <Link href="/key/share" id="h-invite" className="h-act">
        <span className="h-orb">
          <IconKey label="Keys to invite a creator" quiet size={24} />
          <span className="h-badge">
            {keys}
            <span className="k-sr"> {keys === 1 ? "Key" : "Keys"} left</span>
          </span>
          {inviteBonus && (
            <span className="h-badge" aria-hidden="true" style={{ right: "auto", left: -16, padding: "0 6px", background: "linear-gradient(100deg, #b48a3e, #f3dc9c 45%, #c39a4c 70%, #e9cd86)", boxShadow: "0 0 10px rgba(255,212,130,.55)" }}>
              {inviteBonus.label}
            </span>
          )}
        </span>
        Invite
        {inviteBonus && <span className="k-sr">{inviteBonus.line}</span>}
      </Link>
      )}
    </div>
  );
}

/**
 * "Start here" for a member with no sale yet: 1 Copy your link, 2 Post it, 3 Add your post.
 * Under the steps: their code ("Code JULES", its own copy) and Share (the phone's share sheet,
 * or copy where there is none). Step 1 ticks when they copy or share the link or the code,
 * step 2 when they tap it, and all three tick once a post has been added (`added`, from the
 * server). Steps 1 and 2 are remembered on this phone only.
 */
export function StartHere({ link, code = null, storageKey, added }: { link: string | null; code?: string | null; storageKey: string; added: boolean }) {
  const [copied, setCopied] = useState(false);
  const [posted, setPosted] = useState(false);
  const [flash, setFlash] = useState(false);
  const [codeFlash, setCodeFlash] = useState(false);
  const [shareFlash, setShareFlash] = useState<"shared" | "copied" | null>(null);

  useEffect(() => {
    try {
      const saved = JSON.parse(window.localStorage.getItem(storageKey) ?? "{}") as { copied?: boolean; posted?: boolean };
      setCopied(Boolean(saved.copied));
      setPosted(Boolean(saved.posted));
    } catch {
      /* private mode or blocked storage: the ticks just don't persist */
    }
  }, [storageKey]);

  const save = (next: { copied: boolean; posted: boolean }) => {
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(next));
    } catch {
      /* ignore */
    }
  };

  const markCopied = () => {
    setCopied(true);
    save({ copied: true, posted });
  };

  const d1 = copied || added;
  const d2 = posted || added;
  const d3 = added;
  const no = (n: number, done: boolean) => (
    <span className={`h-stepno ${done ? "is-done" : ""}`}>{done ? <IconCheck label="Done" size={12} tone="current" strokeWidth={2.6} /> : <span aria-hidden="true">{n}</span>}</span>
  );

  return (
    <section aria-label="Start here" className="k-dark" style={{ padding: "14px 10px 12px" }}>
      <div className="k-cap k-cap-b k-goldt" style={{ padding: "0 8px 14px" }}>
        {d3 ? "All set" : "Start here"}
      </div>
      <div className="h-steps" role="list">
        <span aria-hidden="true" className={`h-rail ${d1 ? "is-done" : ""}`} style={{ left: "calc(16.666% + 32px)", width: "calc(33.333% - 64px)" }} />
        <span aria-hidden="true" className={`h-rail ${d2 ? "is-done" : ""}`} style={{ left: "calc(50% + 32px)", width: "calc(33.333% - 64px)" }} />
        <div role="listitem" className="flex justify-center">
          {link ? (
            <button
              type="button"
              id="h-copy"
              className="h-act"
              onClick={async () => {
                if (await copyText(link)) {
                  markCopied();
                  setFlash(true);
                  setTimeout(() => setFlash(false), 1800);
                }
              }}
            >
              <span className="h-orb">
                <IconLink label="Your link" quiet size={24} />
                {no(1, d1)}
              </span>
              <span>
                <span className="k-sr">Step 1: </span>
                <span aria-live="polite">{flash ? "Copied" : "Copy your link"}</span>
              </span>
            </button>
          ) : (
            <Link href="/key/card" id="h-copy" className="h-act">
              <span className="h-orb">
                <IconLink label="Your link" quiet size={24} />
                {no(1, d1)}
              </span>
              <span>
                <span className="k-sr">Step 1: </span>Get your link
              </span>
            </Link>
          )}
        </div>
        <div role="listitem" className="flex justify-center">
          <button
            type="button"
            id="h-step-2"
            className="h-act"
            aria-pressed={d2}
            onClick={() => {
              if (added) return;
              setPosted(!posted);
              save({ copied, posted: !posted });
            }}
          >
            <span className="h-orb">
              <IconCamera label="Film it and post it" quiet size={24} />
              {no(2, d2)}
            </span>
            <span>
              <span className="k-sr">Step 2: </span>Post it
            </span>
          </button>
        </div>
        <div role="listitem" className="flex justify-center">
          <Link href="/key/submit" id="h-step-3" className="h-act">
            <span className="h-orb k-gold">
              <IconPlus label="Add your post" quiet size={24} tone="current" strokeWidth={1.8} />
              {no(3, d3)}
            </span>
            <span>
              <span className="k-sr">Step 3: </span>Add your post
            </span>
          </Link>
        </div>
      </div>
      {link && (
        <div className="h-start-share">
          {code ? (
            <button
              type="button"
              id="h-copy-code"
              className="h-codebtn"
              onClick={async () => {
                if (await copyText(code)) {
                  markCopied();
                  setCodeFlash(true);
                  setTimeout(() => setCodeFlash(false), 1800);
                }
              }}
            >
              <span className="k-cap" style={{ color: "#b3a998" }}>
                Code
              </span>
              <b className="k-mono k-goldt">{code}</b>
              <span className="h-codebtn-do" aria-live="polite">
                {codeFlash ? "Copied" : "Copy"}
              </span>
            </button>
          ) : (
            <span />
          )}
          <button
            type="button"
            id="h-share"
            className="h-sharebtn"
            onClick={async () => {
              const how = await shareLink(link, code);
              if (how === "none") return;
              markCopied();
              setShareFlash(how);
              setTimeout(() => setShareFlash(null), 1800);
            }}
          >
            <IconShare label="Share your link" quiet size={18} tone="current" />
            <span aria-live="polite">{shareFlash === "copied" ? "Link copied" : shareFlash === "shared" ? "Shared" : "Share"}</span>
          </button>
        </div>
      )}
    </section>
  );
}
