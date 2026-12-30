import { cache } from "react";
import { inStoreWaitingCount } from "@/lib/key/instore-service";
import { inviteBonusWaitingCount } from "@/lib/key/invite-bonus-service";
import { payoutPreview } from "@/lib/key/payout-service";
import { heldSalesCount, pendingReceiptCount } from "@/lib/key/sales-service";
import { waitlistCount } from "@/lib/key/service";

/**
 * What is waiting on the owner, for the Back Room tab badges and the Home "Needs you" list.
 * Read-only: the same counts the pages already show. One round per request (React cache), and a
 * count that fails reads as 0 so the navigation never breaks a page.
 */
export const backroomCounts = cache(async () => {
  const safe = <T,>(p: Promise<T>, d: T) => p.catch(() => d);
  const [videos, inviteBonuses, joins, receipts, held, preview] = await Promise.all([safe(inStoreWaitingCount(), 0), safe(inviteBonusWaitingCount(), 0), safe(waitlistCount(), 0), safe(pendingReceiptCount(), 0), safe(heldSalesCount(), 0), safe(payoutPreview(), [])]);
  // Same split as the Payouts page: "hold" = no usable payout info, so "Approve & pay all" skips them.
  const ready = preview.filter((r) => !r.hold);
  const noInfo = preview.filter((r) => r.hold && r.cashCents > 0);
  return {
    videos,
    inviteBonuses,
    joins,
    receipts,
    held,
    payReady: ready.length,
    payReadyCents: ready.reduce((s, r) => s + r.cashCents, 0),
    payNoInfo: noInfo.length,
    payNoInfoCents: noInfo.reduce((s, r) => s + r.cashCents, 0),
  };
});

export type BackroomCounts = Awaited<ReturnType<typeof backroomCounts>>;
