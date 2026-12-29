/**
 * Pure rules for the in-store video bonus (David's terms, Nov 2026): ONE paid
 * video per creator, filmed inside an Ulta that carries Laurel Bath House,
 * approved by hand. No DB, no I/O. Unit tested in tests/key-instore.test.ts.
 *
 * It is a bonus, not a sale: the ledger row carries no net value and no
 * bottles, so it never touches Bottles Sold, rank, or the quarterly pot.
 */
import { KEY_CONFIG } from "./config";
import { formatMoney } from "./money";
import { ULTA_DOORS, ultaDoor, type UltaDoor } from "./ulta-doors";

/** `source` of the bonus row in key_attributed_orders. */
export const IN_STORE_SOURCE = "instore_video" as const;

export type InStoreStatus = "requested" | "approved" | "declined";

const DAY = 86_400_000;

/** A request is live while it is waiting or approved. A creator can have one live request, ever paid once. */
export function isLiveInStore(status: string): boolean {
  return status === "requested" || status === "approved";
}

export type InStoreRefusal = "already_paid" | "already_waiting" | "no_post_link" | "no_video_file" | "no_store" | "unknown_store" | "no_terms";

/** Plain messages a creator sees when a request is refused. */
export const IN_STORE_REFUSAL: Record<InStoreRefusal, string> = {
  already_paid: "You already have your in-store video bonus. It's one per creator.",
  already_waiting: "Your in-store video is already with us. We'll get back to you.",
  no_post_link: "Paste your post link or upload your video first.",
  no_video_file: "Upload your video file first. We need the file to run it as an ad.",
  no_store: "Pick your Ulta from the list.",
  unknown_store: "That store isn't on the list. Pick a Laurel Bath House Ulta store.",
  no_terms: "Tick the box to agree to the ad terms first.",
};

/**
 * Can this creator send an in-store video for the bonus?
 *  - one per creator: refused while one is waiting, and for good once one is approved;
 *  - a declined one does not use up the chance (they can send another);
 *  - there must be a video to look at: a submitted post link OR an uploaded video file;
 *  - the store must be one of the Ulta stores that carry Laurel Bath House
 *    (picked by store number from the door list; anything else is refused);
 *  - during the week (the money also buys ad use) the creator must tick the ad
 *    terms box. `needsTerms` comes from inStoreOffer().coversAds on the server,
 *    never from the form.
 */
export function judgeInStoreRequest(args: { existing: Array<{ status: string }>; postHasLink: boolean; hasVideoFile?: boolean; storeNum: string | null | undefined; needsTerms?: boolean; acceptedTerms?: boolean; needsVideoFile?: boolean }): { ok: true; door: UltaDoor } | { ok: false; reason: InStoreRefusal } {
  if (args.existing.some((e) => e.status === "approved")) return { ok: false, reason: "already_paid" };
  if (args.existing.some((e) => e.status === "requested")) return { ok: false, reason: "already_waiting" };
  if (args.needsVideoFile && !args.hasVideoFile) return { ok: false, reason: "no_video_file" };
  if (!args.postHasLink && !args.hasVideoFile) return { ok: false, reason: "no_post_link" };
  if (!(args.storeNum ?? "").trim()) return { ok: false, reason: "no_store" };
  const door = ultaDoor(args.storeNum);
  if (!door) return { ok: false, reason: "unknown_store" };
  if (args.needsTerms && !args.acceptedTerms) return { ok: false, reason: "no_terms" };
  return { ok: true, door };
}

/**
 * When the bonus clears for the payout batch. The normal pending window is
 * counted from the day the creator sent the video in (not from the approval),
 * so a video approved inside the window shows as pending and is payable
 * `payDaysAfterRequest` days after it was sent; one approved later is payable
 * at once. This is the timestamp stored as the ledger row's `ordered_at`.
 */
export function inStoreHoldStart(requestedAt: Date, payDays: number = KEY_CONFIG.inStoreVideo.payDaysAfterRequest, holdDays: number = KEY_CONFIG.pendingHoldDays): Date {
  return new Date(requestedAt.getTime() + (payDays - holdDays) * DAY);
}

export interface InStoreLedgerRow {
  source: typeof IN_STORE_SOURCE;
  /** The member id: with the ledger's unique (source, external_id) this is a second lock on "one paid video per creator". */
  externalId: string;
  memberId: string;
  postId: string | null;
  matchedBy: "bonus";
  status: "credited";
  netCents: 0;
  bottles: 0;
  commissionCents: number;
  orderedAt: Date;
  reviewedBy: string;
  reviewedAt: Date;
}

/** The ONE ledger row an approval writes: the bonus as earnings, with no sale behind it. */
export function inStoreBonusLedgerRow(args: { memberId: string; postId: string | null; bonusCents: number; requestedAt: Date; reviewedBy: string; reviewedAt: Date; payDaysAfterApproval?: number | null }): InStoreLedgerRow {
  return {
    source: IN_STORE_SOURCE,
    externalId: args.memberId,
    memberId: args.memberId,
    postId: args.postId,
    matchedBy: "bonus",
    status: "credited",
    netCents: 0,
    bottles: 0,
    commissionCents: Math.max(0, Math.round(args.bonusCents)),
    // A week request is paid `payDaysAfterApproval` days after it is approved; any other, counted from when it was sent.
    orderedAt: args.payDaysAfterApproval != null ? new Date(args.reviewedAt.getTime() + (args.payDaysAfterApproval - KEY_CONFIG.pendingHoldDays) * DAY) : inStoreHoldStart(args.requestedAt),
    reviewedBy: args.reviewedBy,
    reviewedAt: args.reviewedAt,
  };
}

/**
 * What an in-store video sent in right now earns: the week's amount until it
 * ends, then the usual one. The tests turn the week off (KEY_INSTORE_WEEK=off
 * in the test script) so the standing terms can be checked on any date.
 */
export interface InStoreOffer {
  bonusCents: number;
  /** The week: the money also covers ad use, the ad terms box is required, the faster timing applies. */
  coversAds: boolean;
  /** "within 24 hours" / "within 3 days" */
  answerWithin: string;
  /** Week only: paid this many days after approval (null = the normal timing, counted from when it was sent). */
  payDaysAfterApproval: number | null;
}

export function inStoreOffer(now: Date = new Date(), weekOff: boolean = process.env.KEY_INSTORE_WEEK === "off"): InStoreOffer {
  const c = KEY_CONFIG.inStoreVideo;
  const isWeek = !weekOff && now.getTime() < Date.parse(c.week.endsAt);
  return isWeek
    ? { bonusCents: c.week.bonusCents, coversAds: true, answerWithin: `within ${c.week.approveWithinHours} hours`, payDaysAfterApproval: c.week.payDaysAfterApproval }
    : { bonusCents: c.bonusCents, coversAds: false, answerWithin: `within ${c.approveWithinDays} days`, payDaysAfterApproval: null };
}

/** When the endcap week ends (the one config value). */
export function weekEndsAt(): Date {
  return new Date(KEY_CONFIG.inStoreVideo.week.endsAt);
}

/** "Sun, Jan 3 · 11:59 PM PT": the last minute of the week, as a creator reads it. */
export function weekEndsLabel(end: Date = weekEndsAt()): string {
  const last = new Date(end.getTime() - 60_000);
  const d = last.toLocaleDateString("en-US", { timeZone: "America/Los_Angeles", weekday: "short", month: "short", day: "numeric" });
  const t = last.toLocaleTimeString("en-US", { timeZone: "America/Los_Angeles", hour: "numeric", minute: "2-digit" });
  return `${d} · ${t} PT`;
}

/** "1 day" / "2 days" */
const days = (n: number) => `${n} day${n === 1 ? "" : "s"}`;

/** "Paid 1 day after we approve it." (week) or the normal line. */
export function inStorePayLine(offer: Pick<InStoreOffer, "payDaysAfterApproval"> = inStoreOffer(), c: typeof KEY_CONFIG.inStoreVideo = KEY_CONFIG.inStoreVideo): string {
  return offer.payDaysAfterApproval != null ? `Paid ${days(offer.payDaysAfterApproval)} after we approve it.` : `Paid within ${c.payDaysAfterRequest} days of posting, once approved.`;
}

/** The two in-store rules David asked for (Dec 28 2026), one short line each. */
export const IN_STORE_RULES = ["Tag your post #ad. It's a paid video.", "Film quick and be respectful. No Ulta staff or other shoppers in frame."] as const;

/** "Our ads use your link, so you also earn 15% on every sale from your ad." */
export function inStoreAdLinkLine(linkRate: string): string {
  return `Our ads use your own link, so you also earn ${linkRate} on every sale from your ad.`;
}

/**
 * What a creator agrees to by sending a video in during the week: short, plain, one idea a line.
 * Wording reuses the ad-rights deal (ad-rights.ts). The exact text and
 * KEY_CONFIG.inStoreVideo.week.termsVersion are saved with the request.
 */
export function inStoreAdTerms(linkRate: string, offer: Pick<InStoreOffer, "bonusCents"> = inStoreOffer(), months: number = KEY_CONFIG.adRights.months): string[] {
  const price = inStoreBonusLabel(offer.bonusCents);
  return [
    `You let Laurel Bath House post this video on social and run it as paid ads for ${months} months.`,
    `The ${price} is the full payment for that.`,
    `${inStoreAdLinkLine(linkRate)} That's on top of the ${price}.`,
    "We can trim it, resize it, and add captions, music or our logo. We won't change what you say or use AI to change your face or voice.",
    "You keep ownership. You can keep your post up.",
    "You made this video yourself, and everyone in it said yes to it being an ad.",
    ...IN_STORE_RULES,
  ];
}

/** "$200" ("$250" during the week in config) */
export function inStoreBonusLabel(cents: number = inStoreOffer().bonusCents): string {
  return formatMoney(cents, { whole: true });
}

/** How many Ulta stores carry Laurel Bath House, read from the door list (never typed in by hand). */
export function inStoreDoorCount(): number {
  return ULTA_DOORS.length;
}

/** The one line that says what the week's money also buys. */
export function inStoreAdNote(offer = inStoreOffer()): string {
  return offer.coversAds ? `The ${inStoreBonusLabel(offer.bonusCents)} also covers us sharing your video on social and running it as an ad for ${KEY_CONFIG.adRights.months} months.` : "";
}

/** The fine print, one short line each. Shown behind a tap, never on the face of a screen. */
export function inStoreFinePrint(c: typeof KEY_CONFIG.inStoreVideo = KEY_CONFIG.inStoreVideo, offer = inStoreOffer()): string[] {
  return [
    `${inStoreBonusLabel(offer.bonusCents)} per approved video. Only approved videos are paid.`,
    `One paid video per creator.`,
    `Filmed inside ${c.selectStores}.`,
    `${c.minSeconds} seconds or longer.`,
    `We approve or decline it ${offer.answerWithin}.`,
    inStorePayLine(offer, c),
    offer.coversAds ? inStoreAdNote(offer) : `We may share it on social. Social only.`,
    ...(offer.coversAds ? IN_STORE_RULES : []),
    `Nothing is required. Post only if you want to.`,
  ];
}
