/**
 * THE KEY — the "new application" alert: one short email to David every time
 * a creator applies at /key/apply (David, Dec 9 2026).
 *
 * This file has no DB and no network: which outcomes alert, who gets it, the
 * off switches, what it says, and the send flow with the mailer injected.
 * The request wiring (Next `after()`, so applying never waits on Gmail) is in
 * apply-alert-service.ts. Unit tested in tests/key-apply-alert.test.ts.
 *
 * Only a brand-new application alerts: "added" (in line on the Waitlist) and
 * "trial" (no proofs, started the trial). Applying again ("updated",
 * "already", "joined", "approved") sends nothing.
 *
 * Never logs the email, the applicant's address or anything they typed:
 * log lines carry an outcome word, counts and yes/no values only.
 */
import { KEY_CONFIG } from "./config";
import { keyEmailOffReason, type KeyEmailMessage, type KeyEmailResult } from "./adapters/email";
import { adminLink, alertRecipients, type AlertGate } from "./quarter-alert";
import type { HandlePlatform } from "./handles";

/* ------------------------------------------------------------------ when */

/** The applyAction outcomes that are a genuinely new application. */
export const APPLY_ALERT_KINDS = ["added", "trial"] as const;

export function applyAlertDue(kind: string): boolean {
  return (APPLY_ALERT_KINDS as readonly string[]).includes(kind);
}

/* ------------------------------------------------------------- the gate */

export interface ApplyAlertSwitches {
  /** KEY_CONFIG.applyAlert.enabled. */
  enabled: boolean;
  /** keyEmailOffReason(): tests, KEY_EMAIL=off, MOCK=1, Gmail not connected (null = email can go out). */
  emailOffReason: string | null;
  /** KEY_APPLY_ALERT_EMAIL as typed (may be empty). */
  setting: string | null | undefined;
  /** KEY_CONFIG.applyAlert.to. */
  fallback: string;
}

/** Can the alert go out, and to whom? The reason never contains an address. */
export function applyAlertGate(s: ApplyAlertSwitches): AlertGate {
  if (!s.enabled) return { ok: false, reason: "the apply alert is switched off in the config" };
  if (s.emailOffReason) return { ok: false, reason: s.emailOffReason };
  const who = alertRecipients(s.setting, [s.fallback]);
  if (who.invalid) return { ok: false, reason: "KEY_APPLY_ALERT_EMAIL is not a valid email address" };
  if (!who.to.length) return { ok: false, reason: "no address to send the apply alert to" };
  return { ok: true, to: who.to };
}

/** The gate with today's env and config. KEY_MOCK alone does not stop it (same as the approval email). */
export function applyAlertGateNow(): AlertGate {
  return applyAlertGate({
    enabled: KEY_CONFIG.applyAlert.enabled,
    emailOffReason: keyEmailOffReason(),
    setting: process.env.KEY_APPLY_ALERT_EMAIL,
    fallback: KEY_CONFIG.applyAlert.to,
  });
}

/* ------------------------------------------------------------------ what */

export interface ApplyAlertInput {
  name: string | null;
  email: string;
  handle: string;
  platform: HandlePlatform;
  /** Proofs given, 0 to 3. */
  proofCount: number;
  /** The pasted sale post link, if any. Uploaded screenshots are never linked. */
  proofUrl: string | null;
  trial: boolean;
  /** The app's public address, for the Waitlist link (null = unknown). */
  origin: string | null;
  /** A request made with a member's Key (Dec 9 2026): that member's handle ("Invited by @handle"). */
  invitedBy?: string | null;
}

export const APPLY_ALERT_SUBJECT = "New Creator Army application";

const esc = (v: string) => v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
/** One line, no control characters, capped. */
const line = (v: string | null | undefined, max: number) =>
  (v ?? "")
    .replace(/[\p{Cc}\u2028\u2029]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
const bareHandle = (v: string) => v.replace(/^@+/, "").replace(/[^A-Za-z0-9._]/g, "").slice(0, 40);
const httpLink = (v: string | null | undefined) => {
  const t = line(v, 500);
  return /^https?:\/\/[^\s/]+/i.test(t) ? t : null;
};

/** The public profile, the same links the Waitlist page uses. */
export function profileLink(handle: string, platform: HandlePlatform): string | null {
  const h = bareHandle(handle);
  if (!h) return null;
  return platform === "instagram" ? `https://www.instagram.com/${h}/` : `https://www.tiktok.com/@${h}`;
}

/** The Back Room Waitlist, where David reviews applications (null when the app's address is unknown). */
export function waitlistLink(origin: string | null | undefined): string | null {
  const admin = adminLink(origin);
  return admin ? `${admin}/waitlist` : null;
}

/** The alert: who applied, their profile, their proofs, trial or not, and where to review. Plain text + simple HTML. */
export function buildApplyAlert(input: ApplyAlertInput): Omit<KeyEmailMessage, "to"> {
  const handle = bareHandle(input.handle);
  const platform = input.platform === "instagram" ? "Instagram" : "TikTok";
  const name = line(input.name, 120) || "(not given)";
  const email = line(input.email, 254);
  const profile = profileLink(handle, input.platform);
  const proofs = Math.max(0, Math.min(3, Math.floor(Number(input.proofCount) || 0)));
  const proofUrl = httpLink(input.proofUrl);
  const review = waitlistLink(input.origin);
  const trial = input.trial ? "Yes. They skipped the proofs and started the trial." : "No. Waiting on the Waitlist for you.";
  const inviter = bareHandle(input.invitedBy ?? "");
  const invitedBy = inviter ? `Invited by @${inviter}` : null;
  const subject = `${handle ? `${APPLY_ALERT_SUBJECT}: @${handle}` : APPLY_ALERT_SUBJECT}${invitedBy ? ` · ${invitedBy}` : ""}`;

  const rows: Array<[string, string, string | null]> = [
    ["Name", name, null],
    ["Email", email, null],
    ...(invitedBy ? ([["Invited", `${invitedBy} (they used their Key to ask; no proofs asked)`, null]] as Array<[string, string, string | null]>) : []),
    ["Handle", handle ? `@${handle} on ${platform}` : `(none) on ${platform}`, null],
    ["Profile", profile ?? "(none)", profile],
    ["Proofs", `${proofs} of 3`, null],
    ["Proof link", proofUrl ?? "none", proofUrl],
    ["Trial", trial, null],
  ];
  const foot = "Sent by The Key each time a new creator applies. Applying again does not send another.";

  const text = [
    APPLY_ALERT_SUBJECT,
    "",
    ...rows.map(([k, v]) => `${k}: ${v}`),
    "",
    review ? `Review it on the Waitlist: ${review}` : "Review it on the Waitlist: open the app and go to /key-admin/waitlist",
    "",
    foot,
    "",
  ].join("\n");

  const sans = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif";
  const cell = `font-family:${sans};font-size:14px;line-height:20px;padding:3px 0;vertical-align:top;`;
  const htmlRows = rows
    .map(([k, v, href]) => `<tr><td style="${cell}color:#6b6258;padding-right:14px;white-space:nowrap;">${esc(k)}</td><td style="${cell}color:#1a1714;">${href ? `<a href="${esc(href)}" style="color:#1a1714;">${esc(v)}</a>` : esc(v)}</td></tr>`)
    .join("\n");
  const html = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>${esc(subject)}</title></head>
<body style="margin:0;padding:20px;background:#ffffff;">
<p style="margin:0 0 12px;font-family:${sans};font-size:16px;font-weight:600;color:#1a1714;">${esc(APPLY_ALERT_SUBJECT)}</p>
<table role="presentation" cellpadding="0" cellspacing="0" border="0">
${htmlRows}
</table>
<p style="margin:16px 0;font-family:${sans};font-size:14px;color:#1a1714;">${review ? `<a href="${esc(review)}" style="color:#1a1714;font-weight:600;">Review it on the Waitlist</a>` : "Review it on the Waitlist: open the app and go to /key-admin/waitlist"}</p>
<p style="margin:0;font-family:${sans};font-size:12px;color:#8f8576;">${esc(foot)}</p>
</body>
</html>
`;
  return { subject, text, html };
}

/* ------------------------------------------------------------------ send */

export type ApplyAlertStatus = "sent" | "failed" | "skipped" | "not_new";

/** Since this server started. Read by tests and the log line; never holds an address. */
export const applyAlertCounts = { sent: 0, failed: 0, skipped: 0 };

export interface ApplyAlertDeps {
  gate(): AlertGate;
  send(msg: KeyEmailMessage): Promise<KeyEmailResult>;
  /** One line per application. Never given an address or anything the applicant typed. */
  log(line: string): void;
}

/**
 * Not new → nothing. Email off → nothing sent, counted as skipped. Otherwise
 * build and send once; a refusal or a throw is counted as failed. Never throws.
 */
export async function runApplyAlert(kind: string, input: Omit<ApplyAlertInput, "trial">, deps: ApplyAlertDeps): Promise<ApplyAlertStatus> {
  if (!applyAlertDue(kind)) return "not_new";
  const trial = kind === "trial";
  let status: ApplyAlertStatus = "failed";
  let recipients = 0;
  try {
    const gate = deps.gate();
    if (!gate.ok) {
      status = "skipped";
    } else {
      recipients = gate.to.length;
      const res = await deps.send({ to: gate.to.join(", "), ...buildApplyAlert({ ...input, trial }) });
      status = res.sent ? "sent" : "failed";
    }
  } catch {
    status = "failed";
  }
  applyAlertCounts[status === "sent" ? "sent" : status === "skipped" ? "skipped" : "failed"] += 1;
  try {
    const c = applyAlertCounts;
    deps.log(`[key] apply alert ${status}: trial=${trial} proofs=${Math.max(0, Math.min(3, Math.floor(Number(input.proofCount) || 0)))} recipients=${recipients} (since start: sent=${c.sent} failed=${c.failed} skipped=${c.skipped})`);
  } catch {
    /* logging must not break anything either */
  }
  return status;
}
