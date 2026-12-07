import { clerkClient, clerkMiddleware, createRouteMatcher } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";
import { brandConfig } from "../brand.config";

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
  "/key/apply(.*)",
  "/key/sign-in(.*)",
  "/key/sign-up(.*)",
  "/r/(.*)",
  "/key/details",
  "/api/key/resolve(.*)",
]);

/**
 * The Key creator area (/key and /key/…, never /key-admin — that is team-only
 * like the rest of the CRM). Creators have Clerk accounts now, so every route
 * OUTSIDE this area (CRM pages AND /api/pulse/* etc.) additionally requires
 * the team email allowlist — a creator login must never reach the CRM.
 */
const isCreatorRoute = createRouteMatcher(["/key", "/key/(.*)", "/r/(.*)", "/not-authorized"]);

const TEAM = new Set(brandConfig.teamEmails.map((e) => e.toLowerCase()));
const teamCache = new Map<string, { team: boolean; at: number }>();
const CACHE_MS = 5 * 60_000;

async function isTeamUser(userId: string): Promise<boolean> {
  const hit = teamCache.get(userId);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.team;
  let team = false;
  try {
    const user = await (await clerkClient()).users.getUser(userId);
    const email = user.primaryEmailAddress?.emailAddress?.toLowerCase() ?? (user.emailAddresses[0]?.emailAddress ?? "").toLowerCase();
    team = Boolean(email && TEAM.has(email));
  } catch {
    team = false;
  }
  teamCache.set(userId, { team, at: Date.now() });
  return team;
}

export default clerkMiddleware(async (auth, req) => {
  if (isPublicRoute(req)) return NextResponse.next();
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

export const config = {
  matcher: [
    // Skip Next internals and static files, run on everything else
    "/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|png|gif|svg|ico|webp|woff2?|ttf|map)).*)",
    "/(api|trpc)(.*)",
  ],
};
