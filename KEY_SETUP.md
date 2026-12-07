# The Key — setup

The creator army app, inside CLIFF NOTES. Creator screens live at `/key`, your Back Room at
`/key-admin` (team allowlist only), the shopper Receipt Drop at `/r/[word]`.

Every program number is a placeholder in **`src/lib/key/config.ts`**. Change it there and
every screen, calculator and ledger follows.

## The program, in two parts

**Part 1 · The Creator Army**
- Creators earn 15% of every link or code sale's net value, and 25% of every approved Ulta
  receipt (see section 10). Their audience gets 10% off.
- Bottles Sold = bottles on attributed orders + approved Ulta receipts. Every bottle counts once.
- LBH Funded Quarterly Bonus ("the pot"): it builds itself. Every sale the army makes adds a
  slice to that quarter's pot: **5% of army sales** (your decision, Dec 6 2026;
  `quarterlyBonus.potRateOfArmySales` in the config). You no longer type an amount in.
  - The sales it is built on are the same ones commission is paid on: credited sales only,
    net of refunds, approved Ulta receipts included. Held and rejected sales add nothing
    until you release them.
  - You can add an optional **top-up** for a quarter on the Command Center
    (pot = 5% of sales + top-up). It defaults to $0.
  - To share, a member needs **at least 1 Bottle Sold in that quarter**. The top 10 of those
    members split the pot, in proportion to their bottles within the top 10. Fewer than 10
    sellers: only they split it. Nobody sold: nothing is paid and the pot does not carry over.
  - Every screen shows the live number until you approve the quarter. Approving (only after
    the quarter ends) locks the pot and the split. It pays 3 days after the quarter ends.
  - Creators see the pot in dollars only. The 5% is on the Command Center and nowhere else.
- Payout: PayPal, Venmo, or store credit (+25%).

**Part 2 · The Big Win**
- If Laurel Bath House is sold, in whole or in part, the army gets a share, split by each
  member's share of army lifetime Bottles Sold.
- Display and ledger only. Nothing in this app ever pays it.
- Admin only: unlocks at 15,000 army bottles; the army's share grows with sales, capped at 5%.

Creators never see percentages or formulas, except on "The details" (`/key/details`), the
"10% off" line on the code screen, "+25%" on My Card, and the gift box step of onboarding
(link 15% vs Ulta receipt 25%, and the $200 in-store video bonus). The pot's 5% is not on any
creator screen, including "The details": there it is explained in words.

## Heads-up before you push

1. `vercel.json` runs `npm run db:migrate && npm run build` on every deploy. Pushing this
   branch **applies `drizzle/0009_the_key.sql` and `drizzle/0010_the_key_v2.sql`** to
   whatever database Vercel points at. 0009 only creates `key_*` tables. 0010 only touches
   `key_*` tables (adds tables and columns, drops the old 2×/kicker columns and the old pool
   table). Nothing outside `key_*` changes.
2. **Shopify and the receipt reader go live on deploy if their keys are already set.**
   CLIFF NOTES already uses `SHOPIFY_STORE_DOMAIN` + `SHOPIFY_ADMIN_TOKEN` and
   `ANTHROPIC_API_KEY`. With those present, The Key will create real discount codes when a
   member gets their code or a post link, and will read receipt photos with Claude.
   To keep everything on mocks until you're ready, set **`KEY_MOCK=1`**.
3. Payouts never send on their own. See "Payouts" below.

## 1. What is live vs mock

Each integration has a real version (used only when its env vars are set) and a mock (the
default, and always in tests). The Command Center shows which is which at the bottom.

| Integration | Live when | Until then (mock) |
|---|---|---|
| Shopify order + refund webhooks | `SHOPIFY_WEBHOOK_SECRET` | Webhook returns 503, so no sales are attributed |
| Shopify discount codes (creator + per-post, 10% off; disable / rotate) | `SHOPIFY_STORE_DOMAIN` + `SHOPIFY_ADMIN_TOKEN` | Code is saved in the app only. Codes list says "mock" / "not yet" |
| Gift-box draft order | same Shopify vars (+ optional `KEY_GIFT_BOX_VARIANT_ID`) | No draft order. Ship from the Gift boxes list and mark sent |
| Store credit payouts | same Shopify vars **and** live payouts on | Item is "ready — pay by hand" |
| PayPal + Venmo payouts | `KEY_PAYOUTS_LIVE=true` + `PAYPAL_CLIENT_ID` + `PAYPAL_CLIENT_SECRET` | Every item is "ready — pay by hand" |
| Receipt reader | `ANTHROPIC_API_KEY` | Shopper types the receipt details. Incomplete ones go to review |
| #ad check, TikTok | on by default (public, no key). `KEY_AD_CHECK=off` turns it off | You mark #ad by hand in Posts |
| #ad check, Instagram | `KEY_INSTAGRAM_OEMBED_TOKEN` | You mark #ad by hand in Posts |
| Photo storage (receipts, Lounge) | `BLOB_READ_WRITE_TOKEN` | Photo isn't kept. The row still saves |
| Scheduled Lounge posts | `INNGEST_EVENT_KEY` + `INNGEST_SIGNING_KEY` (already set) | Posts still go out the next time anyone opens The Lounge |

`KEY_MOCK=1` forces every row above to mock.

## 2. Env vars (Vercel → Settings → Environment Variables)

| Var | For |
|---|---|
| `KEY_MOCK` | `1` = everything stays a mock |
| `KEY_APP_URL` | Public URL of this app, used in invite links. Optional (falls back to the request host) |
| `SHOPIFY_WEBHOOK_SECRET` | Verifying Shopify webhooks |
| `SHOPIFY_STORE_DOMAIN`, `SHOPIFY_ADMIN_TOKEN` | Already set. The token also needs: `write_discounts`, `write_draft_orders`, `read_customers`, `write_customers`, `write_store_credit_account_transactions` |
| `KEY_GIFT_BOX_VARIANT_ID` | Shopify variant id of the LBH TRAVELER GIFT BOX. Optional |
| `KEY_PAYOUTS_LIVE` | Must be exactly `true` for money to move |
| `PAYPAL_CLIENT_ID`, `PAYPAL_CLIENT_SECRET` | PayPal app with **Payouts** enabled (covers PayPal and Venmo) |
| `PAYPAL_ENV` | `sandbox` to test. Anything else = live |
| `ANTHROPIC_API_KEY` | Already set. Receipt reader |
| `KEY_OCR_MODEL` | Optional model override for the receipt reader |
| `KEY_INSTAGRAM_OEMBED_TOKEN` | Meta app token with oEmbed Read. Optional |
| `KEY_AD_CHECK` | `off` to disable the automatic #ad check |
| `BLOB_READ_WRITE_TOKEN` | Vercel Blob, for receipt and Lounge photos |

## 3. Migrations

- `drizzle/0009_the_key.sql` — first Key tables.
- `drizzle/0010_the_key_v2.sql` — the simplified program: held sales, code expiry / disable /
  rotate, gift box requests, The Lounge (posts, replies, reactions, flags, scheduled),
  quarterly bonus pools with your amount and the top-10 split. Drops the 2× and kicker
  columns and `key_pool_snapshots`.
- The pot (Dec 2026) needs **no migration**. The pot is computed from the sales ledger, and
  the top-up reuses the existing `key_bonus_pools.amount_cents` column (empty = $0). A
  quarter gets a row there only when you save a top-up or approve it.
- Apply with `npm run db:migrate`, or let the Vercel build do it.
- `drizzle/meta` still has no snapshot for 0007. The 0009 and 0010 snapshots are correct, so
  future `npm run db:generate` runs come out clean.

## 4. Shopify webhooks (Settings → Notifications → Webhooks, JSON)

- **Order payment** (`orders/paid`) → `https://<your-domain>/api/webhooks/shopify/key`
- **Refund create** (`refunds/create`) → same URL
- Copy the signing secret into `SHOPIFY_WEBHOOK_SECRET`.

### How a sale gets credited — "the code gives the discount, the link gives the credit"

1. The order carries the creator's **link** (the `lbh_key` cart attribute) → credited automatically.
2. **Code only**, no link → credited, unless it looks like a leak. Then it is **held**:
   - the shopper came from a coupon site (Honey, RetailMeNot, Capital One Shopping, Coupert,
     Rakuten, Slickdeals and more — the list is in config), or
   - the code's code-only uses today are over 3× its 14-day daily average (never under 5 a day).
3. Held sales wait in **Back Room → Held sales**. Approve → credit. Reject → no credit. Nothing
   held counts toward bottles, earnings, the leaderboard or the bonus.

Codes: per-post codes (JULES3) stop 30 days after they're made. In **Back Room → Codes** you
can disable any code (no credit from that moment) or rotate it (old code off, new code on the
same link). Tap a code to see its daily use and where a spike starts.

Refunds: a refund takes back the commission and the bottles. If the sale was already paid,
it comes out of the creator's next earnings. If the sale was held, the refund is held with it.

## 5. Clerk

Creators sign up at `/key/sign-up`. Turn sign-ups on in Clerk, and remove the Clerk-level
allowlist if one is set. The CRM is still team-only: middleware checks
`brand.config.ts → teamEmails` on every non-`/key` page and every API route. A creator login
that hits the CRM is sent to `/key`, or gets a 403 on API calls.

## 6. Storefront (Hydrogen) — NOT in this repo, still to do

`laurelbathhouse.com/[word]` and `/[word]/[n]` must do two things:

1. **Apply the code** (for example redirect through `/discount/<CODE>?redirect=/`).
2. **Set the `lbh_key` cart attribute** to `jules` or `jules/3`. This is what gives the
   creator the credit. Without it every sale is "code only".

To find the right code for a link, the storefront can call this app:

```
GET https://<this-app>/api/key/resolve?slug=jules      → { ok, slug, code: "JULES", active }
GET https://<this-app>/api/key/resolve?slug=jules/3    → { ok, slug, code: "JULES3", active, expiresAt }
```

It follows rotations (returns the new code) and reports an expired per-post code as
`active: false` — then set the cart attribute but skip the discount.

## 7. Payouts

- Nothing sends without you pressing **Approve & pay all**.
- Even then, money only moves when `KEY_PAYOUTS_LIVE=true` and the PayPal keys are set.
  Otherwise each item is recorded as "ready — pay by hand", and you tick "I paid this".
- Live: PayPal goes to the member's PayPal email; Venmo goes to their phone or @handle
  (PayPal Payouts with the Venmo wallet); store credit is issued in Shopify. A member with
  nothing on file stays "pay by hand". Each batch uses one fixed id with PayPal, so a retry
  can't pay twice. "Refresh PayPal status" pulls the per-person result.
- Quarterly bonus (the pot): it builds on its own; add a top-up on the Command Center if you
  want → approve after the quarter ends (this locks the pot and the split) → the top-10
  payouts join the batch from quarter end + 3 days.

## 8. The Lounge

Built into the app as a feed (not live chat): posts with optional photo and Drop, key
reactions, replies one level deep, one pinned post, automatic posts (rank moves into the top
10, army milestones), and "Report", which pulls a post aside until you decide. A new Drop is
pinned automatically and lights the badge. "Send as alert" lights the badge and the Home
card — it does not send a push, text or email. Run it from **Back Room → The Lounge**.

## 9. Not built / good to know

- Drop page: "Ulta doors near you" (distance, stock) from the design needs store data we
  don't have. Left out.
- Drop Builder: "Budget cap", "Keys to release" and "Release near" are saved as notes. They
  don't cap payouts or send Keys. Commission and the store-credit bonus are program-wide.
- Onboarding: the "audience read" score and follower counts in the design are not built
  (no data source). The W-9 row on My Card is a reminder only.
- Waitlist invites: the app makes the link; you send it.
- The Shopify and PayPal calls are covered by tests on what we send and how we read the
  reply, never against the real services. Do one small real run of each before relying on
  it (PayPal has a sandbox: `PAYPAL_ENV=sandbox`).

## 10. Ulta receipts at 25%, the in-store video bonus, and the guide

**Ulta receipts pay 25%** (`ultaReceiptCommissionRate` in config; David's decision, Dec 2026).
- Applied at the moment a receipt is approved (by you or by auto-approve), on the same receipt
  amount as before. Link and code sales stay 15%.
- A receipt approved before this change keeps what it earned. Nothing is recalculated.
- A receipt bottle is still one Bottle Sold, and receipt sales feed the quarterly bonus like
  any sale.
- **Back Room → Receipts** shows what each receipt will earn (to review) or did earn
  (approved). **Payouts** splits the batch into link sales, Ulta receipts and bonuses.

**In-store video bonus: $200, one per creator** (`inStoreVideo` in config; your terms from
Nov 2026: filmed inside an Ulta that carries Laurel Bath House, 8 seconds or longer, you
approve within 3 days, paid within 3 days of posting once approved, social use only, nothing
required).
- Creator: on **Submit**, turn on "Filmed inside Ulta", pick the store, send. The post needs
  a submitted link first. One waiting or approved request per creator; a second is refused.
  A declined one can be sent again.
- The store list is `src/lib/key/ulta-doors.ts`: the same door list as the website's store
  locator (generated from Ulta's door export). Regenerate it from the next export; don't
  hand-edit. The server refuses a store number that is not on it. The app cannot see where
  a video was filmed, so your approval is the check.
- You: **Back Room → Posts → In-store videos**. Approve adds $200 to the creator's earnings.
  Decline needs a reason (the creator sees it) and adds nothing.
- Nothing pays on approval. The $200 shows as pending until 3 days after the creator sent the
  video in (`payDaysAfterRequest`), then it is in the next batch on **Payouts**, which still
  needs "Approve & pay all". Set `payDaysAfterRequest` to 0 to make it payable the moment
  you approve.
- It is a bonus, not a sale: no Bottle Sold, no rank, nothing into the quarterly bonus.

Creators are told plainly, wherever the $200 appears: "$200 per approved video. Only approved
videos are paid."

**Submit tracker**: the live card on Submit shows "You earn 15%" on orders, a highlighted
Ulta receipts row ("Ulta bonus · You earn 25%"), a "Copy my receipt link" button (the full
public `/r/<word>?p=<n>` link for that post, built from `KEY_APP_URL` or the request host),
and the $200 in-store video callout beside it.

**Limited-time invite bonus: $100 store credit** (`inviteBonus` in config).
- When a creator invited with a member's Key sells their first bottle, the inviter gets $100
  in LBH store credit, once you approve it. One per invited creator. House invites pay nobody.
- "First bottle" means a sale that counts: credited, past the 3-day check, not refunded. If
  the first sale is refunded before you approve, there is no bonus; their next sale that
  counts can bring it back. The first sale has to happen between `startsOn` and the end of
  `endsOn` (default Dec 31, 2026), Pacific time. It is not retroactive.
- To stop it: set `enabled: false`, or change `endsOn`. The badge and every line about it
  disappear on their own. Bonuses already earned are still paid.
- You: **Back Room → Posts → Invite bonuses**. Each row shows the inviter, the invited
  creator, the qualifying sale, and anything worth a second look (the buyer looks like either
  creator, it is their only sale, the two accounts share an email, payout account or
  address). Nothing is declined for you. There is no timer: rows are found when you open the
  queue, and when the inviter opens Share Key.
- Approving queues $100 of store credit for the inviter: flat, no +25%, store credit whatever
  their payout method. It is issued with the next batch on **Payouts** ("Approve & pay all");
  with Shopify in mock mode it reads "ready — pay by hand".
- It is a bonus, not a sale: no Bottle Sold, no rank, nothing into the pot.

**The guide**: `/key/guide` ("What not to do"), linked from the gift box step, Submit and My
Card. All of its copy is in `src/lib/key/guide.ts`.

**Migrations**: `drizzle/0013_key_instore_videos.sql` creates one new table,
`key_instore_videos`, and two indexes. `drizzle/0014_key_invite_bonuses.sql` creates
`key_invite_bonuses` with its indexes and adds one nullable column, `buyer_flags`, to
`key_attributed_orders`. Both only add, can run twice, and change no existing row.

## Checks

`npm run typecheck` · `npm test` · `npm run build` (the build needs a Clerk publishable
key, as before).
