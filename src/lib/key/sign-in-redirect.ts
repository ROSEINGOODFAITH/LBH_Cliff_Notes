/**
 * Where a signed-out creator goes, and where they come back to.
 *
 * Signed-out page requests to The Key (/key/…, /key-admin) go to OUR branded
 * sign-in (/key/sign-in), not Clerk's hosted page, with the page they asked
 * for in ?redirect_url=. The sign-in and sign-up pages read that value back
 * through safeRedirectPath, so it can only ever be a path on this site.
 *
 * Pure (no Clerk, no Next): middleware runs on the edge and imports this.
 * Unit tested in tests/key-sign-in-redirect.test.ts.
 */

export const KEY_SIGN_IN_PATH = "/key/sign-in";
export const KEY_SIGN_UP_PATH = "/key/sign-up";

/** /key, /key/…, /key-admin, /key-admin/… (not /keyboard, not /api/key/…). */
export function isKeySignInArea(pathname: string): boolean {
  return /^\/key(-admin)?(\/|$)/.test(pathname);
}

/**
 * A full page load (typed URL, link opened, refresh), as opposed to an in-app
 * navigation (Next's RSC fetch) or a prefetch. Only full loads get our own
 * sign-in redirect: on an in-app navigation a stale session token reads as
 * "signed out" (Clerk can only refresh it on a full load), and redirecting
 * those bounced a signed-in creator between the page and /key/sign-in forever
 * (seen live Dec 9 2026). In-app navigations fall through to Clerk's protect().
 */
export function isFullPageLoad(h: { get(name: string): string | null }): boolean {
  if (h.get("rsc") || h.get("next-router-prefetch") || h.get("next-router-state-tree") || h.get("purpose") === "prefetch") return false;
  const dest = h.get("sec-fetch-dest");
  if (dest) return dest === "document";
  return (h.get("accept") ?? "").includes("text/html");
}

/** The sign-in/up pages themselves: never sent to, never returned to (no loops). */
export function isKeyAuthPage(pathname: string): boolean {
  return /^\/key\/sign-(in|up)(\/|$)/.test(pathname);
}

const PROBE = "http://same-origin.invalid";

/**
 * A redirect target we will follow: a path on this site ("/key/brief?x=1"),
 * or null. Accepts a full URL only when its host is this site's host (Clerk
 * sometimes writes the whole address). Rejects other sites, "//evil.com",
 * "/\evil.com", javascript:, control characters, and the sign-in/up pages.
 */
export function safeRedirectPath(value: unknown, opts?: { host?: string | null }): string | null {
  const raw = Array.isArray(value) ? value[0] : value;
  if (typeof raw !== "string") return null;
  let v = raw.trim();
  if (!v || v.length > 2048) return null;
  // Browsers read "\" as "/", so "/\evil.com" would leave the site. No control characters either.
  if (/[\u0000-\u001f\u007f\\]/.test(v)) return null;
  if (/^[a-z][a-z0-9+.-]*:/i.test(v)) {
    const host = (opts?.host ?? "").split(",")[0].trim().toLowerCase();
    if (!host) return null;
    try {
      const u = new URL(v);
      if ((u.protocol !== "https:" && u.protocol !== "http:") || u.host.toLowerCase() !== host) return null;
      v = `${u.pathname}${u.search}${u.hash}`;
    } catch {
      return null;
    }
  }
  if (!v.startsWith("/") || v.startsWith("//")) return null;
  let u: URL;
  try {
    u = new URL(v, PROBE);
  } catch {
    return null;
  }
  if (u.origin !== PROBE) return null;
  if (isKeyAuthPage(u.pathname)) return null;
  return `${u.pathname}${u.search}${u.hash}`;
}

/**
 * Where middleware sends a signed-out visitor who asked for pathname+search:
 * "/key/sign-in?redirect_url=<that page>". Plain "/key/sign-in" when there is
 * nothing worth coming back to (home, the auth pages, anything unsafe).
 */
export function keySignInRedirect(pathname: string, search: string = ""): string {
  const back = safeRedirectPath(`${pathname}${search}`);
  if (!back || back === "/key") return KEY_SIGN_IN_PATH;
  return `${KEY_SIGN_IN_PATH}?redirect_url=${encodeURIComponent(back)}`;
}
