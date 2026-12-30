/**
 * What the Payouts page's "Approve & pay all" button calls (David, Dec 29 2026): run the batch,
 * then email a short reminder to every member the batch had to skip because nothing usable is on
 * file for paying them, and say in the confirmation how many were paid, skipped and reminded.
 *
 * The batch itself is payout-service.ts (approveAndPayAll): a skipped member's money is not
 * touched there. The reminders run through `defer` AFTER the batch is saved (the action passes
 * next/server's after()), so the click never waits on Gmail and a mail problem can't fail or undo
 * a payout. Each member is reminded at most once per press and once per 24 hours
 * (payout-reminder-service.ts). Tested in tests/key-payout-hold-db.test.ts.
 */
import { keyEmailOffReason, type PayoutAdapter } from "./adapters";
import { PAYOUT_REMINDER_EVERY_MS } from "./payout-reminder-email";
import { lastPayoutReminders, sendPayoutReminders, type PayoutReminderDeps } from "./payout-reminder-service";
import { approveAndPayAll, type ApprovePayAllResult } from "./payout-service";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const people = (n: number) => `${n} ${n === 1 ? "creator" : "creators"}`;

export async function approvePayAllAndRemind(
  approvedBy: string,
  opts: PayoutReminderDeps & { now?: Date; adapter?: PayoutAdapter; defer?: (task: () => Promise<unknown>) => void } = {},
): Promise<ApprovePayAllResult & { reminding: number }> {
  const now = opts.now ?? new Date();
  const res = await approveAndPayAll(approvedBy, now, opts.adapter ? { adapter: opts.adapter } : {});
  if (!res.skipped.length) return { ...res, reminding: 0 };
  // Everything below is about email only. The batch is already saved: nothing here can change it.
  try {
    let off: string | null = null;
    try {
      off = opts.mailer ? (opts.mailer.live ? null : "email is off") : keyEmailOffReason();
    } catch {
      off = null;
    }
    const recent = await lastPayoutReminders(res.skipped.map((r) => r.memberId), new Date(now.getTime() - PAYOUT_REMINDER_EVERY_MS)).catch(() => new Map<string, Date>());
    const noEmail = res.skipped.filter((r) => !EMAIL_RE.test((r.email ?? "").trim()));
    const already = res.skipped.filter((r) => !noEmail.includes(r) && recent.has(r.memberId));
    const due = res.skipped.filter((r) => !noEmail.includes(r) && !recent.has(r.memberId));
    let started = due.length > 0 && !off;
    if (started) {
      const task = () => sendPayoutReminders(due, res.batchId ?? null, now, opts).catch(() => ({ sent: 0, notSent: due.length }));
      try {
        (opts.defer ?? ((t) => void t()))(task);
      } catch {
        started = false; // nowhere to run it: the batch still stands
      }
    }
    const notes = [
      started ? `${people(due.length)} being reminded by email now` : due.length ? `no reminder email went to ${people(due.length)} (email is off here): tell them yourself` : "",
      already.length ? `${people(already.length)} already reminded in the last 24 hours` : "",
      noEmail.length ? `${people(noEmail.length)} with no email on file` : "",
    ].filter(Boolean);
    return { ...res, reminding: started ? due.length : 0, message: `${res.message} Reminders: ${notes.join(" · ")}.` };
  } catch {
    return { ...res, reminding: 0 };
  }
}
