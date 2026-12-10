/**
 * The "new application" alert — request wiring. Everything it decides is in
 * apply-alert.ts (pure, unit tested).
 *
 * The send is handed to Next's `after()`, so it runs once the applicant's
 * page has already been answered: applying never waits on Gmail, and nothing
 * here can change where they are sent or make applying fail. It goes out
 * through the Key's existing Gmail mailer (adapters/email.ts).
 */
import { after } from "next/server";
import { keyEmail } from "./adapters/email";
import { applyAlertCounts, applyAlertDue, applyAlertGateNow, runApplyAlert, type ApplyAlertInput } from "./apply-alert";

/** Call right after submitApplication and before any redirect. Returns at once; never throws. */
export function alertNewApplication(kind: string, input: Omit<ApplyAlertInput, "trial">): void {
  if (!applyAlertDue(kind)) return;
  try {
    after(async () => {
      await runApplyAlert(kind, input, { gate: applyAlertGateNow, send: (msg) => keyEmail().send(msg), log: (l) => console.log(l) });
    });
  } catch {
    applyAlertCounts.failed += 1;
    console.log(`[key] apply alert failed: could not be scheduled (since start: failed=${applyAlertCounts.failed})`);
  }
}
