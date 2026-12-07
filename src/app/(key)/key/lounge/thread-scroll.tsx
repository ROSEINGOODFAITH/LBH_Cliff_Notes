"use client";

import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";

/**
 * The scrolling part of The Lounge thread.
 *
 * Opening at the newest message, staying there when a message is added, and
 * keeping the reader's place when earlier messages load above are all done by
 * CSS (.k-thread is a column-reverse scroller, so its resting point is the
 * end). This component adds the three things CSS cannot do:
 *
 *  1. `bottomKey` is the id of the newest message when it is the viewer's
 *     own. When it changes (they just sent one) the thread jumps to the end,
 *     even if they had scrolled up to read.
 *  2. On a phone, while a message or reply box has the cursor, the tab bar,
 *     pinned post and topic chips step aside (they come back when the box
 *     loses it). Where the keyboard lies over the page (iPhone), the pinned
 *     column is also resized to the part of the screen that is still
 *     visible, so the composer sits directly on top of the keyboard.
 *  3. Opening The Lounge marks it read, so a refresh of the thread (after a
 *     reaction or a reply) would lose the "N new" line. `keepHref` is this
 *     view's address with the line's position in it; putting it in the
 *     address bar lets those refreshes draw the line in the same place.
 */
export function ThreadScroll({ bottomKey, keepHref, children }: { bottomKey: string; keepHref: string | null; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const last = useRef(bottomKey);

  useEffect(() => {
    if (!keepHref) return;
    // One tick later, so the app router is listening and takes the new address as its own.
    const t = window.setTimeout(() => {
      const here = window.location.pathname + window.location.search;
      if (here !== keepHref && keepHref.startsWith(`${window.location.pathname}?`)) window.history.replaceState(null, "", keepHref + window.location.hash);
    }, 0);
    return () => window.clearTimeout(t);
  }, [keepHref]);

  useLayoutEffect(() => {
    if (last.current === bottomKey) return;
    last.current = bottomKey;
    if (bottomKey && ref.current) ref.current.scrollTop = 0; // 0 is the end of a column-reverse scroller
  }, [bottomKey]);

  useEffect(() => {
    const scroller = ref.current;
    const shell = scroller?.closest<HTMLElement>(".k-fixed");
    if (!scroller || !shell) return;
    const vv = window.visualViewport;
    const touch = window.matchMedia("(pointer: coarse)").matches;
    const isField = (el: unknown): el is HTMLElement => el instanceof HTMLElement && shell.contains(el) && el.matches("textarea, input[type=text], input:not([type])");

    let typing = false; // on a touch screen, a message or reply box in the column has the cursor
    let composing = false; // ...and it is the message box (the composer shows its tag chips)
    let sawKeyboard = false; // the screen got shorter while it did
    let width = window.innerWidth;
    let full = window.innerHeight; // the tallest the page has been at this width (no keyboard)

    /** The keyboard lies over the page (iPhone): the visible part is clearly shorter than the page. */
    const covered = () => Boolean(vv && vv.scale < 1.01 && window.innerHeight - vv.height > 100);
    const short = () => covered() || window.innerHeight < full - 100;

    const apply = () => {
      if (vv && covered()) {
        shell.style.setProperty("--k-vv-h", `${Math.round(vv.height)}px`);
        shell.style.setProperty("--k-vv-top", `${Math.max(0, Math.round(vv.offsetTop))}px`);
      } else {
        shell.style.removeProperty("--k-vv-h");
        shell.style.removeProperty("--k-vv-top");
      }
      if (typing || covered()) shell.dataset.kb = "1";
      else delete shell.dataset.kb;
      if (typing && composing) shell.dataset.compose = "1";
      else delete shell.dataset.compose;
    };
    const onViewport = () => {
      if (Math.abs(window.innerWidth - width) > 1) {
        width = window.innerWidth; // rotated: measure again
        full = window.innerHeight;
      } else if (!typing) full = Math.max(full, window.innerHeight);
      if (typing) {
        if (short()) sawKeyboard = true;
        else if (sawKeyboard) typing = composing = sawKeyboard = false; // keyboard put away while the cursor stayed in the box
      }
      apply();
      const at = document.activeElement;
      if (isField(at) && scroller.contains(at)) at.scrollIntoView({ block: "nearest" }); // keep an open reply box in view
    };
    const start = (e: Event) => {
      if (!touch || !isField(e.target)) return;
      if (!typing) sawKeyboard = short();
      typing = true;
      composing = Boolean((e.target as HTMLElement).closest(".k-composer"));
      apply();
    };
    // Leaving the box brings the tab bar back, which moves things. Wait a beat (so going from one box to
    // another does not flash it) and never do it while a finger or mouse button is still down, or the tap
    // that took the cursor away would land on something that just moved.
    let pressed = false;
    let leaving = 0;
    const leave = () => {
      window.clearTimeout(leaving);
      leaving = window.setTimeout(() => {
        if (pressed || isField(document.activeElement)) return;
        typing = composing = sawKeyboard = false;
        apply();
      }, 80);
    };
    const press = () => {
      pressed = true;
    };
    const release = () => {
      pressed = false;
      if (typing && !isField(document.activeElement)) leave();
    };
    shell.addEventListener("focusin", start);
    shell.addEventListener("click", start); // a tap on a box that already has the cursor brings the keyboard back
    shell.addEventListener("focusout", leave);
    window.addEventListener("pointerdown", press, true);
    window.addEventListener("pointerup", release, true);
    window.addEventListener("pointercancel", release, true);
    window.addEventListener("resize", onViewport);
    vv?.addEventListener("resize", onViewport);
    vv?.addEventListener("scroll", onViewport);
    if (isField(document.activeElement)) start({ target: document.activeElement } as unknown as Event);
    apply();
    return () => {
      shell.removeEventListener("focusin", start);
      shell.removeEventListener("click", start);
      shell.removeEventListener("focusout", leave);
      window.removeEventListener("pointerdown", press, true);
      window.removeEventListener("pointerup", release, true);
      window.removeEventListener("pointercancel", release, true);
      window.clearTimeout(leaving);
      window.removeEventListener("resize", onViewport);
      vv?.removeEventListener("resize", onViewport);
      vv?.removeEventListener("scroll", onViewport);
      delete shell.dataset.kb;
      delete shell.dataset.compose;
      shell.style.removeProperty("--k-vv-h");
      shell.style.removeProperty("--k-vv-top");
    };
  }, []);

  return (
    <div ref={ref} className="k-thread" role="log" aria-label="Messages, oldest first" tabIndex={0}>
      {children}
    </div>
  );
}
