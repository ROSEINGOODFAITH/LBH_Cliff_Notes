/**
 * THE KEY — owner alerts (David, Dec 28 2026): one short plain-text email to the owner when
 *  1. someone joins through an endcap fast-pass link, and
 *  2. someone sends in an in-store video (a file or a post link), and
 *  3. (Dec 29 2026) a creator sets or changes how they are paid.
 *
 * Pure: the text, and the send flow with everything outside injected. Who gets it and whether
 * email can go out at all is the SAME gate as the quarter-end alert (quarter-alert.ts:
 * KEY_ALERT_EMAIL, else the first team email in brand.config.ts; nothing in a test run, with
 * MOCK=1, with KEY_EMAIL=off or without Gmail). The wiring is owner-alerts-service.ts.
 * An alert never blocks or fails what the creator did: runOwnerAlert never throws.
 * Unit tested in tests/key-owner-alerts.test.ts.
 */
import { KEY_CONFIG } from "./config";
import type { AlertGate } from "./quarter-alert";

export interface OwnerMail {
  subject: string;
  body: string;
}

const when = (at: Date) =>
  `${new Intl.DateTimeFormat("en-US", { timeZone: KEY_CONFIG.timeZone, weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(at)} PT`;

/** One line, no line breaks (a handle or a link typed by a creator goes into a subject and a body). */
const line = (s: string | null | undefined, max = 300) => (s ?? "").replace(/[\r\n\t]+/g, " ").trim().slice(0, max);

/** "The Key: @handle joined with an endcap pass" */
export function buildPassJoinAlert(a: { handle: string; email: string | null; at: Date; adminUrl?: string | null }): OwnerMail {
  const handle = line(a.handle, 60) || "@member";
  return {
    subject: `The Key: ${handle} joined with an endcap pass`,
    body: [`${handle} just joined The Key with an endcap pass link.`, "", `Handle: ${handle}`, `Email: ${line(a.email, 200) || "unknown"}`, `When: ${when(a.at)}`, ...(a.adminUrl ? ["", `Members: ${a.adminUrl}`] : [])].join("\n"),
  };
}

/** "The Key: new in-store video from @handle" */
export function buildInStoreVideoAlert(a: { handle: string; store: string; endcap: boolean; hasFile: boolean; postUrl: string | null; n: number; max: number; at: Date; reviewUrl: string | null }): OwnerMail {
  const handle = line(a.handle, 60) || "@member";
  const video = a.hasFile ? `Uploaded file${a.postUrl ? `, and post link: ${line(a.postUrl)}` : " (play it in the Back Room)"}` : a.postUrl ? `Post link: ${line(a.postUrl)}` : "Post link (on their post)";
  return {
    subject: `The Key: new in-store video from ${handle}`,
    body: [
      `${handle} sent in an in-store video. It is waiting for your approval.`,
      "",
      `Store: ${line(a.store, 120)}${a.endcap ? " (endcap store)" : " (no endcap, shelf video)"}`,
      `Video: ${video}`,
      `This is video ${Math.min(a.n, a.max)} of ${a.max} for them.`,
      `Sent: ${when(a.at)}`,
      "",
      a.reviewUrl ? `Review it: ${a.reviewUrl}` : "Review it in the Back Room, under Posts.",
    ].join("\n"),
  };
}

/**
 * "The Key: @handle set their payout: PayPal" (David, Dec 29 2026): a creator set or changed how
 * they are paid themselves (the payout page or My Card), so money that was waiting on them is ready
 * to pay. `destination` is already masked (payout-choice.ts maskPayoutHandle): never the full
 * PayPal email or phone. Not sent when the team sets it for them in the Back Room.
 */
export function buildPayoutSetAlert(a: { handle: string; methodName: string; destination: string | null; waiting: string | null; at: Date; payUrl: string | null }): OwnerMail {
  const handle = line(a.handle, 60) || "@member";
  const method = line(a.methodName, 40) || "Store credit";
  return {
    subject: `The Key: ${handle} set their payout: ${method}`,
    body: [
      `${handle} just set how they want to be paid.`,
      "",
      `Handle: ${handle}`,
      `Method: ${method}`,
      `To: ${line(a.destination, 120) || "nothing on file"}`,
      `Waiting for them now: ${line(a.waiting, 40) || "nothing payable yet"}`,
      `When: ${when(a.at)}`,
      "",
      a.waiting ? (a.payUrl ? `Ready to pay: ${a.payUrl}` : "Ready to pay: the Back Room, under Payouts.") : a.payUrl ? `Payouts: ${a.payUrl}` : "Nothing to pay them yet.",
    ].join("\n"),
  };
}

export type OwnerAlertOutcome = { sent: true; to: number } | { sent: false; reason: string };

/**
 * Send one owner alert. Never throws: a closed gate, a mailer error or a broken logger all end in
 * `{ sent: false }`, so the creator's action that triggered it is never affected.
 */
export async function runOwnerAlert(deps: { gate: () => AlertGate; send: (m: { to: string[] } & OwnerMail) => Promise<void>; log?: (line: string) => void }, mail: OwnerMail): Promise<OwnerAlertOutcome> {
  const log = (l: string) => {
    try {
      deps.log?.(l);
    } catch {
      /* a logger must not break anything */
    }
  };
  try {
    const g = deps.gate();
    if (!g.ok) {
      log(`[key] owner alert not sent ("${mail.subject}"): ${g.reason}`);
      return { sent: false, reason: g.reason };
    }
    await deps.send({ to: g.to, ...mail });
    log(`[key] owner alert sent ("${mail.subject}") to ${g.to.length} address${g.to.length === 1 ? "" : "es"}`);
    return { sent: true, to: g.to.length };
  } catch (e) {
    const reason = e instanceof Error ? e.message : "unknown error";
    log(`[key] owner alert FAILED ("${mail.subject}"): ${reason}`);
    return { sent: false, reason };
  }
}
