"use server";

import { after } from "next/server";
import { redirect } from "next/navigation";
import { enterWithPass, saveHandleAndEnter } from "@/lib/key/endcap-pass-service";
import { isWellFormedPass } from "@/lib/key/endcap-pass";
import { alertPassJoined } from "@/lib/key/owner-alerts-service";
import { parseHandleInput } from "@/lib/key/handles";
import { appOrigin, getKeyUser, getMemberForUser } from "@/lib/key/session";

/** Fast pass, the one question (only when we know no handle): their TikTok or Instagram, then straight in. */
export async function passHandleAction(fd: FormData) {
  const token = String(fd.get("token") ?? "");
  if (!isWellFormedPass(token)) redirect("/key");
  const back = `/key/pass/${token}`;
  const user = await getKeyUser();
  if (!user) redirect(`/key/sign-in?redirect_url=${encodeURIComponent(back)}`);
  // Checked again from the start: the pass, the signed-in email, the member.
  const entry = await enterWithPass(token, user, { getMember: getMemberForUser, origin: await appOrigin() });
  // First time in: tell the owner, after the response (never in the creator's way).
  if (entry.kind === "in" && entry.joined) after(() => alertPassJoined(entry.member));
  if (entry.kind !== "need_handle") redirect(entry.kind === "in" ? "/key/endcaps" : back);
  const parsed = parseHandleInput(String(fd.get("handle") ?? ""), String(fd.get("platform") ?? ""));
  if (!parsed.handle) redirect(`${back}?err=handle`);
  const done = await saveHandleAndEnter(entry.member, { handle: parsed.handle, platform: parsed.platform });
  if (done.kind === "in" && done.joined) after(() => alertPassJoined(done.member));
  redirect(done.kind === "in" ? "/key/endcaps" : back);
}
