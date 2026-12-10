import { inngest } from "@/lib/inngest";
import { KEY_CONFIG } from "@/lib/key/config";
import { runUseItOrLoseIt } from "@/lib/key/filter-service";
import { syncInviteBonuses } from "@/lib/key/invite-bonus-service";

/**
 * THE KEY — "use it or lose it" and the VIP List, once a day (7:10 AM Pacific).
 *
 * Puts trial members with a credited sale inside their 30 days on the VIP
 * List, sends the day-20 reminder, then pauses every member (except those who
 * earned or were given the VIP List) whose 30 days are over with no credited Bottle Sold:
 * active members, and trial members who claimed their Key but never finished
 * onboarding (not retroactive: the clock never starts before
 * KEY_CONFIG.useItOrLoseIt.startsAt), and sends each one the kind email once.
 * Every write is a guarded UPDATE, so a retried or repeated run changes
 * nothing twice and sends no second email. Then it looks for new invite
 * bonuses (syncInviteBonuses: one INSERT per bonus, emails sent once).
 */
export const KEY_DAILY_FILTER_CRON = `TZ=${KEY_CONFIG.timeZone} 10 7 * * *`;

export const keyUseItOrLoseIt = inngest.createFunction({ id: "key-use-it-or-lose-it" }, { cron: KEY_DAILY_FILTER_CRON }, async ({ step }) => {
  const filter = await step.run("pause-and-promote", async () => {
    const r = await runUseItOrLoseIt(new Date());
    return { checked: r.checked, paused: r.paused.length, emailed: r.emailed, promoted: r.promoted.length };
  });
  // Invite bonuses (Dec 9 2026): find the ones whose sale passed its check window. Safe to repeat;
  // a NEW one emails the inviter ("You earned $50") and David once. Its own step, so a failure here
  // never undoes or repeats the pause step.
  const bonuses = await step.run("invite-bonuses", async () => syncInviteBonuses(new Date()));
  return { ...filter, bonusesFound: bonuses.created, bonusesVoided: bonuses.voided };
});
