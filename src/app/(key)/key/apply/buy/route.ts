import { NextResponse } from "next/server";
import { trialBottle, trialBuyUrl } from "@/lib/key/filter";
import { trialByToken } from "@/lib/key/filter-service";
import { isWellFormedToken } from "@/lib/key/invites";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Trial step 1's "Buy now" without JavaScript (the dropdown is a GET form):
 *   GET /key/apply/buy?v=<variant gid or number>&t=<trial token>
 * Looks up the trial's own code by its token, checks the bottle is on the
 * hand-kept list (KEY_CONFIG.trial.bottles), and sends them to checkout with
 * the code applied. Anything off (bad token, no code yet, a bottle not on the
 * list) goes back to /key/apply. The code never rides on this URL.
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const back = NextResponse.redirect(new URL("/key/apply", url), 302);
  const token = url.searchParams.get("t");
  const bottle = trialBottle(url.searchParams.get("v"));
  if (!bottle || !isWellFormedToken(token)) return back;
  const trial = await trialByToken(token).catch(() => null);
  if (!trial?.code) return back;
  return NextResponse.redirect(trialBuyUrl(trial.code, bottle.variantId), 302);
}
