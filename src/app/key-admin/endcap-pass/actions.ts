"use server";

import { requireTeamMember } from "@/lib/auth";
import { passCsv, parsePassEmails, passExpiry, passLink, passSecret, signPass } from "@/lib/key/endcap-pass";
import { appOrigin } from "@/lib/key/session";

export type PassLinksState = { ok: boolean; message: string; rows: Array<{ email: string; link: string }>; bad: string[]; csv?: string };

/** Back Room: one fast-pass link per pasted email. Makes links only: nothing is sent, nothing is saved. */
export async function makePassLinksAction(_prev: PassLinksState | null, fd: FormData): Promise<PassLinksState> {
  await requireTeamMember();
  const { emails, bad } = parsePassEmails(String(fd.get("emails") ?? ""));
  if (!emails.length) return { ok: false, message: bad.length ? "None of those look like emails." : "Paste at least one email.", rows: [], bad };
  const secret = passSecret();
  if (!secret) return { ok: false, message: "The app has no CLERK_SECRET_KEY here, so links can't be signed.", rows: [], bad };
  const exp = passExpiry();
  if (exp.getTime() <= Date.now()) return { ok: false, message: "The endcap week (and its grace days) is over. Change the end date in config first.", rows: [], bad };
  const origin = await appOrigin();
  const rows = emails.map((email) => ({ email, link: passLink(origin, signPass({ email, exp }, secret)) }));
  return { ok: true, message: `${rows.length} link${rows.length === 1 ? "" : "s"} made. They work until ${exp.toLocaleString("en-US", { timeZone: "America/Los_Angeles", dateStyle: "medium", timeStyle: "short" })} PT.`, rows, bad, csv: passCsv(rows) };
}
