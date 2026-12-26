"use client";

import { useEffect } from "react";

type Fbq = ((...args: unknown[]) => void) & { callMethod?: (...a: unknown[]) => void; queue: unknown[]; push?: unknown; loaded?: boolean; version?: string };
declare global {
  interface Window {
    fbq?: Fbq;
    _fbq?: Fbq;
  }
}

const SENT = "key-apply-sent";

/**
 * Meta's pixel for the apply page only (Dec 25 2026), so an ad can aim for people who apply with proof.
 *  - PageView once per page load; "Lead" once per application sent. A refresh or a shared "in line" link sends nothing.
 *  - Automatic collection is off (autoConfig false): the handle, the email and the proofs are never sent to Meta.
 */
export function ApplyPixel({ pixelId, applied, leadOk, cookieName }: { pixelId: string | null; applied: boolean; leadOk: boolean; cookieName: string }) {
  useEffect(() => {
    if (!pixelId) return;
    if (!window.fbq) {
      const n = function (...args: unknown[]) {
        if (n.callMethod) n.callMethod(...args);
        else n.queue.push(args);
      } as Fbq;
      n.queue = [];
      n.push = n;
      n.loaded = true;
      n.version = "2.0";
      window.fbq = n;
      window._fbq = n;
      const el = document.createElement("script");
      el.async = true;
      el.src = "https://connect.facebook.net/en_US/fbevents.js";
      document.head.appendChild(el);
      n("set", "autoConfig", false, pixelId);
      n("init", pixelId);
      n("track", "PageView");
    }
  }, [pixelId]);

  useEffect(() => {
    // Set when the form is really sent. The guards sit on the form and run first (a bad form is already stopped here);
    // React sits on the document and stops every server-action submit, so this has to listen in between.
    const box = document.querySelector<HTMLElement>(".key-app");
    if (!box) return;
    const onSubmit = (e: SubmitEvent) => {
      if (!e.defaultPrevented) safely(() => sessionStorage.setItem(SENT, "1"));
    };
    box.addEventListener("submit", onSubmit);
    return () => box.removeEventListener("submit", onSubmit);
  }, []);

  useEffect(() => {
    if (!applied) return;
    // The one-time ticket is spent on first view, so a refresh or a shared link never counts again.
    safely(() => (document.cookie = `${cookieName}=; Max-Age=0; path=/key/apply; secure; samesite=lax`));
    let sent = false;
    safely(() => {
      sent = sessionStorage.getItem(SENT) === "1";
      sessionStorage.removeItem(SENT);
    });
    // Counted only when this browser sent the form AND the server accepted it (held bot-check applications don't count).
    if (pixelId && sent && leadOk) window.fbq?.("track", "Lead", { content_name: "The Key application" });
  }, [pixelId, applied, leadOk, cookieName]);
  return null;
}

/** Private browsing can refuse storage: then nothing is counted, and the form still works. */
function safely(fn: () => void) {
  try {
    fn();
  } catch {
    /* no storage */
  }
}
