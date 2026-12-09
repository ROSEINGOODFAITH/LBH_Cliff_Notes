/**
 * The app's one public address. Clerk production only works on
 * laurelbathhouse.com hosts, so live traffic on the old *.vercel.app address
 * is sent here. /api stays reachable on both (Shopify webhooks and Inngest
 * call the vercel.app address server to server).
 */
export const APP_HOST = "key.laurelbathhouse.com";
export const APP_ORIGIN = `https://${APP_HOST}`;

/** Where a request should be sent instead, or null to serve it as is. Production only. */
export function canonicalRedirect(v: {
  vercelEnv?: string | null;
  host?: string | null;
  pathname: string;
  search?: string | null;
}): string | null {
  if (v.vercelEnv !== "production") return null;
  const host = (v.host ?? "").split(",")[0].trim().toLowerCase();
  if (!/\.vercel\.app$/.test(host)) return null;
  if (v.pathname === "/api" || v.pathname.startsWith("/api/")) return null;
  return `${APP_ORIGIN}${v.pathname}${v.search ?? ""}`;
}

/** KEY_APP_URL when set, else the canonical address in production (so emailed links never use vercel.app). */
export function fixedAppUrl(env: Record<string, string | undefined> = process.env): string | undefined {
  const set = env.KEY_APP_URL?.trim();
  if (set) return set;
  return env.VERCEL_ENV === "production" ? APP_ORIGIN : undefined;
}
