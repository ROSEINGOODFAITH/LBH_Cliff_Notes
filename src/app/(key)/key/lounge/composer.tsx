"use client";

import { useActionState, useCallback, useEffect, useRef, useState, type MouseEvent } from "react";
import type { LoungeSendState } from "../actions";

/** Tapping a control must not take the cursor out of the message box: that would drop the phone keyboard. */
const keepFocus = (e: MouseEvent) => e.preventDefault();

const LINE = 22;
const MAX_LINES = 5;

/**
 * The Lounge composer, built like a messaging app: one row with the photo
 * button, a message box that grows up to a few lines, and the gold send
 * button. Tags (and "about the Drop") are a chip row that shows above the box
 * only while a message is being written, so it never crowds that row.
 *
 * On a phone Return makes a new line and the gold button sends; with a real
 * keyboard Enter sends and Shift+Enter makes a new line. Sending refreshes the
 * thread in place, so the box keeps the cursor and the keyboard stays up.
 */
export function Composer({
  action,
  view,
  topics,
  viewTopic,
  drop,
  maxChars,
}: {
  action: (prev: LoungeSendState | null, fd: FormData) => Promise<LoungeSendState>;
  /** The thread view the form is sent from (topic chip, pages loaded). */
  view: string;
  topics: readonly string[];
  /** The topic chip the thread is filtered by, if any: new messages start with that tag. */
  viewTopic: string | null;
  drop: { id: string; name: string } | null;
  maxChars: number;
}) {
  const box = useRef<HTMLTextAreaElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const unsent = useRef<string | null>(null);
  const [focused, setFocused] = useState(false);
  const [hasText, setHasText] = useState(false);
  const [photo, setPhoto] = useState<string | null>(null);
  const [tag, setTag] = useState<string | null>(viewTopic);
  const [aboutDrop, setAboutDrop] = useState(false);
  const [note, setNote] = useState<LoungeSendState | null>(null);

  const fit = useCallback(() => {
    const el = box.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, LINE * MAX_LINES + 20) + 2}px`;
    setHasText(el.value.trim().length > 0);
  }, []);

  const [state, send] = useActionState(async (prev: LoungeSendState | null, fd: FormData) => {
    // The message is on its way: empty the box at once, like a messaging app.
    unsent.current = String(fd.get("body") ?? "");
    if (box.current) box.current.value = "";
    fit();
    return action(prev, fd);
  }, null);

  // The answer came back. Sent: reset the extras. Not sent: put the words back so nothing is lost.
  useEffect(() => {
    if (!state) return;
    setNote(state.ok && !state.held ? null : state);
    if (state.ok) {
      setPhoto(null);
      setAboutDrop(false);
      setTag(viewTopic);
    } else if (box.current && !box.current.value && unsent.current) {
      box.current.value = unsent.current;
    }
    unsent.current = null;
    fit();
  }, [state, viewTopic, fit]);

  useEffect(() => setTag(viewTopic), [viewTopic]);

  // Something is being written. (The chip row also shows while the box has the cursor on a phone; that part is CSS,
  // switched by thread-scroll.tsx together with the tab bar, so the screen only re-arranges at one safe moment.)
  const draft = hasText || photo !== null || aboutDrop || tag !== viewTopic;
  const chip = (on: boolean) =>
    ({ flexShrink: 0, height: 30, padding: "0 10px", borderRadius: 9999, border: `1px solid ${on ? "#141210" : "#b9ae9e"}`, background: on ? "#141210" : "transparent", color: on ? "#e6c780" : "#3a342d", fontSize: 12, fontWeight: on ? 600 : 400, whiteSpace: "nowrap", cursor: "pointer" }) as const;

  return (
    <form
      id="end"
      action={send}
      className="k-composer flex flex-col"
      data-draft={draft ? "1" : undefined}
      style={{ flexShrink: 0, gap: 6, background: "#ece6dc", borderTop: "1px solid #b9ae9e" }}
      onSubmit={() => {
        // Keep the cursor in the box (and the keyboard up) if they were typing.
        if (document.activeElement === box.current || focused) requestAnimationFrame(() => box.current?.focus());
      }}
    >
      <input type="hidden" name="view" value={view} />
      <input type="hidden" name="topic" value={tag ?? ""} />
      {drop && aboutDrop && <input type="hidden" name="dropId" value={drop.id} />}

      {note && (
        <p role={note.ok ? "status" : "alert"} style={{ margin: 0, fontSize: 12, lineHeight: "17px", color: note.ok ? "#4f4840" : "#8a2c12" }}>
          {note.ok ? "Sent. It is waiting for a quick review before the army sees it." : note.error}
        </p>
      )}

      <div className="k-chips items-center" role="group" aria-label="Tag this message" style={{ gap: 5, overflowX: "auto" }}>
        {topics.map((t) => (
          <button key={t} type="button" aria-pressed={tag === t} onMouseDown={keepFocus} onClick={() => setTag(tag === t ? null : t)} style={chip(tag === t)}>
            {t}
          </button>
        ))}
        {drop && (
          <button type="button" aria-pressed={aboutDrop} onMouseDown={keepFocus} onClick={() => setAboutDrop(!aboutDrop)} style={chip(aboutDrop)}>
            {drop.name} Drop
          </button>
        )}
        {photo && (
          <button
            type="button"
            aria-label={`Remove the photo ${photo}`}
            onMouseDown={keepFocus}
            onClick={() => {
              if (file.current) file.current.value = "";
              setPhoto(null);
            }}
            style={chip(true)}
          >
            Photo added ✕
          </button>
        )}
      </div>

      <div className="flex items-end" style={{ gap: 8 }}>
        <label
          aria-label={photo ? "Change the photo" : "Add a photo"}
          className={`flex items-center justify-center${photo ? " k-gold" : ""}`}
          style={{ flexShrink: 0, width: 44, height: 44, border: photo ? 0 : "1px solid #b9ae9e", borderRadius: 9999, color: photo ? "#2a1e08" : "#3a342d", cursor: "pointer", position: "relative", overflow: "hidden" }}
        >
          <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
            <rect x="2.5" y="5" width="15" height="11" rx="2" />
            <circle cx="10" cy="10.5" r="3" />
            <path d="M7 5l1-2h4l1 2" />
          </svg>
          <input ref={file} type="file" name="photo" accept="image/*" onChange={(e) => setPhoto(e.target.files?.[0]?.name ?? null)} style={{ position: "absolute", inset: 0, opacity: 0, cursor: "pointer" }} />
        </label>
        <label htmlFor="lounge-msg" className="k-sr">
          Message the army
        </label>
        <textarea
          ref={box}
          id="lounge-msg"
          name="body"
          rows={1}
          maxLength={maxChars}
          placeholder="Message the army…"
          autoComplete="off"
          enterKeyHint="enter"
          onInput={() => {
            if (note) setNote(null);
            fit();
          }}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onKeyDown={(e) => {
            // A real keyboard: Enter sends, Shift+Enter is a new line. A phone: Return is always a new line.
            if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
            if (!window.matchMedia("(hover: hover) and (pointer: fine)").matches) return;
            e.preventDefault();
            if (e.currentTarget.value.trim() || photo) e.currentTarget.form?.requestSubmit();
          }}
          style={{ flex: 1, minWidth: 0, height: 44, maxHeight: LINE * MAX_LINES + 22, boxSizing: "border-box", resize: "none", padding: "10px 16px", border: "1px solid #b9ae9e", borderRadius: 22, background: "#f4efe7", color: "#1a1714", fontFamily: "inherit", fontSize: 16, lineHeight: `${LINE}px`, outlineOffset: 0 }}
        />
        <button type="submit" aria-label="Send" disabled={!hasText && !photo} onMouseDown={keepFocus} className="k-gold flex items-center justify-center" style={{ flexShrink: 0, width: 44, height: 44, border: 0, borderRadius: 9999, cursor: "pointer", opacity: hasText || photo ? 1 : 0.55 }}>
          <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
            <path d="M3 9h11M10 4.500 14.500 9 10 13.500" />
          </svg>
        </button>
      </div>
    </form>
  );
}
