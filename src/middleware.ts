import { clerkClient, clerkMiddleware, createRouteMatcher } from "@clerk/nextjs/server";
import { NextResponse, type NextFetchEvent, type NextRequest } from "next/server";
import { brandConfig } from "../brand.config";
import { isTeamEmail } from "./lib/clerk-email";
import { canonicalRedirect } from "./lib/key/canonical-host";
import { isFullPageLoad, isKeySignInArea, keySignInRedirect } from "./lib/key/sign-in-redirect";

/**
 * Public routes — everything else requires a signed-in user.
 *  - /sign-in        Clerk sign-in
 *  - /join           public affiliate signup (P3)
 *  - /api/health     unauthenticated health check
 *  - /api/webhooks   Shopify / Inngest webhooks (verified by signature, P3+)
 *  - The Key (creator army) public pages: invite landing, waitlist, creator
 *    sign-in/up, and the shopper Receipt Drop (/r/[word]).
 */
const isPublicRoute = createRouteMatcher([
  "/sign-in(.*)",
  "/join(.*)",
  "/api/health",
  "/api/webhooks(.*)",
  "/api/inngest(.*)",
  "/key/i/(.*)",
  // Endcap fast pass landing: opens signed out (it then sends them to sign in with that email).
  "/key/pass/(.*)",
  "/key/apply(.*)",
  "/key/sign-in(.*)",
  "/key/sign-up(.*)",
  "/r/(.*)",
  "/key/details",
  "/api/key/resolve(.*)",
  // The daily audience-check run: no Clerk session, the route checks a Bearer token (KEY_AUDIENCE_TOKEN).
  "/api/key/audience-checks(.*)",
]);

/**
 * The Key creator area (/key and /key/…, never /key-admin — that is team-only
 * like the rest of the CRM). Creators have Clerk accounts now, so every route
 * OUTSIDE this area (CRM pages AND /api/pulse/* etc.) additionally requires
 * the team email allowlist — a creator login must never reach the CRM.
 */
const isCreatorRoute = createRouteMatcher(["/key", "/key/(.*)", "/r/(.*)", "/not-authorized"]);

const teamCache = new Map<string, { team: boolean; at: number }>();
const CACHE_MS = 5 * 60_000;

async function isTeamUser(userId: string): Promise<boolean> {
  const hit = teamCache.get(userId);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.team;
  let team = false;
  try {
    // By verified primary email, never by Clerk user id (ids change when the Clerk instance changes).
    team = isTeamEmail(await (await clerkClient()).users.getUser(userId), brandConfig.teamEmails);
  } catch {
    team = false;
  }
  teamCache.set(userId, { team, at: Date.now() });
  return team;
}

const clerk = clerkMiddleware(async (auth, req) => {
  if (isPublicRoute(req)) return NextResponse.next();
  // Signed out on a Key page (/key/…, /key-admin): our own sign-in, then back here.
  // Only page loads (GET/HEAD); /api and form posts keep Clerk's 404 below. /key/sign-in is public, so no loop.
  const { pathname, search } = req.nextUrl;
  if (isKeySignInArea(pathname) && (req.method === "GET" || req.method === "HEAD") && isFullPageLoad(req.headers) && !(await auth()).userId) {
    return NextResponse.redirect(new URL(keySignInRedirect(pathname, search), req.url));
  }
  const { userId } = await auth.protect();
  if (isCreatorRoute(req)) return NextResponse.next();
  if (!(await isTeamUser(userId))) {
    if (req.nextUrl.pathname.startsWith("/api/")) {
      return NextResponse.json({ ok: false, error: "Not authorized" }, { status: 403 });
    }
    return NextResponse.redirect(new URL("/key", req.url));
  }
  return NextResponse.next();
});

/** Live pages on the old vercel.app address move to key.laurelbathhouse.com first (Clerk production only works there). */
export default function middleware(req: NextRequest, ev: NextFetchEvent) {
  const to = canonicalRedirect({
    vercelEnv: process.env.VERCEL_ENV,
    host: req.headers.get("x-forwarded-host") ?? req.headers.get("host"),
    pathname: req.nextUrl.pathname,
    search: req.nextUrl.search,
  });
  if (to) return NextResponse.redirect(to, 308);
  return clerk(req, ev);
}

export const config = {
  matcher: [
    // Skip Next internals and static files, run on everything else
    "/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|png|gif|svg|ico|webp|woff2?|ttf|map)).*)",
    "/(api|trpc)(.*)",
    // Stored images end in .png/.jpg, which the first line skips; without Clerk running here the
    // image route can't see who is signed in and every image says "Not found".
    "/key/img/(.*)",
    // Same for stored in-store videos (/key/video/....mp4 or .mov), team only.
    "/key/video/(.*)",
  ],
};
