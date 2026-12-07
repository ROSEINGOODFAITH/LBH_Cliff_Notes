import { NonRetriableError } from "inngest";
import { inngest } from "@/lib/inngest";
import { quarterOf } from "@/lib/key/bonus";
import { QUARTER_ALERT_CRON, isDayBeforeQuarterEnd, quarterAlertKey } from "@/lib/key/quarter-alert";
import { QuarterAlertSendError, sendQuarterAlert } from "@/lib/key/quarter-alert-service";

/**
 * THE KEY — the quarter-end alert email to the owner.
 *
 * `keyQuarterAlertCheck` runs every morning at 8:00 Pacific. On the day before
 * the quarter's last day (Dec 30, Mar 30, Jun 29, Sep 29) it emits ONE event
 * whose id is fixed for the quarter. Inngest drops a second event with the
 * same id, so a retried or repeated schedule run cannot start a second send.
 *
 * `keyQuarterAlertSend` handles that event: it reads the live pot and emails
 * it. It also checks the app's own "sent" record first (see
 * quarter-alert-service.ts). A failure before the email goes out is retried;
 * a failure while sending is NOT retried, so the owner can never get it twice.
 */
export const keyQuarterAlertCheck = inngest.createFunction({ id: "key-quarter-alert-check" }, { cron: QUARTER_ALERT_CRON }, async ({ step }) => {
  const now = new Date();
  if (!isDayBeforeQuarterEnd(now)) return { due: false };
  const period = quarterOf(now).label;
  await step.sendEvent("quarter-alert-due", { name: "key/quarter.alert.due", id: quarterAlertKey(period), data: { period } });
  return { due: true, period };
});

export const keyQuarterAlertSend = inngest.createFunction(
  { id: "key-quarter-alert-send", idempotency: "event.data.period" },
  { event: "key/quarter.alert.due" },
  async ({ step }) =>
    step.run("send-quarter-alert", async () => {
      try {
        return await sendQuarterAlert({ test: false });
      } catch (e) {
        if (e instanceof QuarterAlertSendError) throw new NonRetriableError(e.message);
        throw e;
      }
    }),
);
