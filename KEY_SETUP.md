# The Key — setup

The creator army app, inside CLIFF NOTES. Creator screens live at `/key`, your Back Room at
`/key-admin` (team allowlist only), the shopper Receipt Drop at `/r/[word]` and `/r/[word]/[n]`
(shared as `laurelbathhouse.com/r/[word]`, which the storefront sends here; switch back to this app's
own address with `receipts.useStorefrontLink: false`).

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
  - To share, a member needs **at least 1 Bottle Sold in that quarter**. The **top 5** of those
    members split the pot (your decision, Dec 2026; it was 10), in proportion to their bottles
    within the top 5. Fewer than 5 sellers: only they split it. Nobody sold: nothing is paid
    and the pot does not carry over.
  - Every screen shows the live number until you approve the quarter. Approving (only after
    the quarter ends) locks the pot and the split. It pays 3 days after the quarter ends.
  - **A quarter ends at midnight Pacific** (your decision, Dec 2026). A sale at 11:59 pm in
    Los Angeles on Dec 31 is a Q4 sale; 12:00 am is Q1. Which quarter a sale, receipt or
    refund belongs to, "days left", the leaderboard's "This quarter", and when
    "Approve payout" opens all follow that line. The pay date is the start of the third day
    after, Pacific (Dec 31 → Jan 3). Daylight saving is handled by the real time zone
    (`KEY_CONFIG.timeZone`). Before this the line was midnight UTC (4 pm Pacific, 5 pm in
    summer).
  - **The day before a quarter ends you get an email** with the pot, the top 5 and what is
    waiting on you. See "Quarter-end alert" below.
  - Creators see the 5% (your decision, Dec 2026): wherever the pot is explained it says
    Laurel Bath House adds 5% of every sale the army makes, on top of what creators earn.
    The number comes from the config, so changing the rate there changes every screen.
- Payout: PayPal, Venmo, or store credit (+25%).

**Part 2 · The Big Win**
- If Laurel Bath House is sold, in whole or in part, the army gets a share, split by each
  member's share of army lifetime Bottles Sold.
- Display and ledger only. Nothing in this app ever pays it.
- Admin only: unlocks at 15,000 army bottles; the army's share grows with sales, capped at 5%.

Creators never see percentages or formulas, except on "The details" (`/key/details`), the
"10% off" line on the code screen, "+25%" on My Card, the pot's 5% wherever the pot is
explained (Army, Home, The details, the invite page), the Submit tracker ("You earn 15%" on
orders, "You earn 25%" on Ulta receipts). The path screens (Pick your scent, Your path, the
Home strip, My Card) show counts and dollars only: "2 of 5" and the $200 in-store video bonus.

## Heads-up before you push

1. `vercel.json` runs `npm run db:migrate && npm run build` on every deploy. Pushing this
   branch **applies `drizzle/0009_the_key.sql` and `drizzle/0010_the_key_v2.sql`** to
   whatever database Vercel points at. 0009 only creates `key_*` tables. 0010 only touches
   `key_*` tables (adds tables and columns, drops the old 2×/kicker columns and the old pool
   table). Nothing outside `key_*` changes.
2. **Shopify and the receipt reader go live on deploy if their keys are already set.**
   CLIFF NOTES already uses `SHOPIFY_STORE_DOMAIN` + the Shopify sign-in (see "Connecting Shopify") and
   `ANTHROPIC_API_KEY`. With those present, The Key will create real discount codes when a
   member gets their code or a post link, and will read receipt photos with Claude.
   To keep everything on mocks until you're ready, set **`KEY_MOCK=1`**.
3. Payouts never send on their own. See "Payouts" below.
4. **The approval email is the one thing `KEY_MOCK=1` does not hold back.** If the Gmail
   values CLIFF NOTES already uses are set, tapping **Approve** on the Waitlist sends a real
   email to that person. To stop it, set **`KEY_EMAIL=off`**. See "Approving the waitlist".
5. Pushing also applies `drizzle/0011_key_approval_email.sql`: eight new columns and one index
   on `key_invites`, nothing removed. Safe on a database that already has rows.
6. Pushing also applies `drizzle/0016_key_scent_path.sql` (see "Scent-first onboarding and
   Your path"): three new columns on `key_gift_box_requests`, one new table, and the
   one-request-per-member index becomes one-per-member-per-kind. No row is changed or removed.
   Gift box requests made before it are kept as VIP box requests.

## 1. What is live vs mock

Each integration has a real version (used only when its env vars are set) and a mock (the
default, and always in tests). The Command Center shows which is which at the bottom.

| Integration | Live when | Until then (mock) |
|---|---|---|
| Shopify order + refund webhooks | `SHOPIFY_WEBHOOK_SECRET` | Webhook returns 503, so no sales are attributed |
| Shopify discount codes (creator + per-post, 10% off; disable / rotate) | `SHOPIFY_STORE_DOMAIN` + either `SHOPIFY_CLIENT_ID` and `SHOPIFY_CLIENT_SECRET`, or `SHOPIFY_ADMIN_TOKEN` | Code is saved in the app only. Codes list says "mock" / "not yet" |
| Draft order for a scent or a VIP box | same Shopify vars (+ optional `KEY_GIFT_BOX_VARIANT_ID` for the box; a scent uses the variant ID saved with it in "This month's scents") | No draft order, nothing created in Shopify. Ship from the Ship list and mark sent |
| Free mini for an approved Ulta receipt ($0 draft order + "Your free mini — claim it" email with its checkout link; Shopify checkout collects the address) | same Shopify vars (`write_draft_orders`) + the email values below; mini variants live in `receipts.miniVariants` | No draft order and no email. The receipt shows under Receipts → Minis with "Make link + email" for when Shopify is live |
| Store credit payouts | same Shopify vars **and** live payouts on | Item is "ready — pay by hand" |
| PayPal + Venmo payouts | `KEY_PAYOUTS_LIVE=true` + `PAYPAL_CLIENT_ID` + `PAYPAL_CLIENT_SECRET` | Every item is "ready — pay by hand" |
| Receipt reader | `ANTHROPIC_API_KEY` | The shopper sends only a photo, an email and a mini, so every receipt goes to review (Bottles and LBH $ can be set as you approve) |
| #ad check, TikTok | on by default (public, no key). `KEY_AD_CHECK=off` turns it off | You mark #ad by hand in Posts |
| #ad check, Instagram | `KEY_INSTAGRAM_OEMBED_TOKEN` | You mark #ad by hand in Posts |
| Photo storage (receipts, Lounge) | `BLOB_READ_WRITE_TOKEN` | Photo isn't kept. The row still saves |
| Scheduled Lounge posts | `INNGEST_EVENT_KEY` + `INNGEST_SIGNING_KEY` (already set) | Posts still go out the next time anyone opens The Lounge |
| Approval email (Waitlist → Approve) | `GMAIL_CLIENT_ID` + `GMAIL_CLIENT_SECRET` + `GMAIL_REFRESH_TOKEN` (already set for CLIFF NOTES), and not `KEY_EMAIL=off`, and not `MOCK=1` | No email. The Waitlist says "Couldn't email — copy the link and send it yourself" and shows the link |
| Quarter-end alert email | Gmail vars (`GMAIL_CLIENT_ID`, `GMAIL_CLIENT_SECRET`, `GMAIL_REFRESH_TOKEN`) + the Inngest vars above | No email. The Command Center says "Quarter-end alert: off" and why |
| New application alert (email to David on every new apply) | Gmail vars, and not `KEY_EMAIL=off`, and not `MOCK=1` | No email. One log line per application says "skipped" |

| No-code sign-up link (rides on the approval email) | `CLERK_SECRET_KEY` (already set), and not `KEY_CLERK_INVITE=off`, and not `MOCK=1` | The emailed link uses the normal sign-up, so Clerk asks them for an emailed code |

`KEY_MOCK=1` forces every row above to mock **except the approval email and its no-code
sign-up link**, which have their own off switches (`KEY_EMAIL=off`, `KEY_CLERK_INVITE=off`).

## 2. Env vars (Vercel → Settings → Environment Variables)

| Var | For |
|---|---|
| `KEY_MOCK` | `1` = everything stays a mock |
| `KEY_APP_URL` | Public URL of this app, used in invite links (including the emailed one). Optional: without it the link uses the address you are on when you tap Approve, which is right on the live site |
| `KEY_EMAIL` | `off` = never send the approval email. Anything else (or unset) = send it when Gmail is connected |
| `GMAIL_CLIENT_ID`, `GMAIL_CLIENT_SECRET`, `GMAIL_REFRESH_TOKEN` | Already set for CLIFF NOTES. The approval email goes out through the same Gmail connection |
| `GMAIL_SENDER` | Optional. The From address. Unset = the connected Gmail mailbox |
| `KEY_CLERK_INVITE` | `off` = approval links use the normal sign-up (Clerk asks for a code). Anything else (or unset) = the emailed link carries a Clerk invitation, so no code is asked |
| `KEY_ALERT_EMAIL` | Where the quarter-end alert goes. Owner only: it shows the 5% and every share. Optional: if empty it goes to the first email in `teamEmails` in `brand.config.ts`. Several addresses can be separated by commas |
| `KEY_APPLY_ALERT_EMAIL` | Where the new application alert goes. Optional: if empty it goes to `applyAlert.to` in `src/lib/key/config.ts` (david@un8brands.com). Several addresses can be separated by commas |
| `SHOPIFY_WEBHOOK_SECRET` | Verifying Shopify webhooks |
| `SHOPIFY_STORE_DOMAIN` | `laurelbathhouse.myshopify.com` (just `laurelbathhouse` works too) |
| `SHOPIFY_CLIENT_ID`, `SHOPIFY_CLIENT_SECRET` | The new way to sign in: a Shopify Dev Dashboard app. See "Connecting Shopify" below |
| `SHOPIFY_ADMIN_TOKEN` | The old way: a `shpat_` token from an admin-created custom app. If set, it wins over the client ID/secret. Needs the same scopes |
| `KEY_GIFT_BOX_VARIANT_ID` | Shopify variant id of the LBH TRAVELER GIFT BOX (the VIP Ulta box). Optional |
| `KEY_PAYOUTS_LIVE` | Must be exactly `true` for money to move |
| `PAYPAL_CLIENT_ID`, `PAYPAL_CLIENT_SECRET` | PayPal app with **Payouts** enabled (covers PayPal and Venmo) |
| `PAYPAL_ENV` | `sandbox` to test. Anything else = live |
| `ANTHROPIC_API_KEY` | Already set. Receipt reader |
| `KEY_OCR_MODEL` | Optional model override for the receipt reader |
| `KEY_INSTAGRAM_OEMBED_TOKEN` | Meta app token with oEmbed Read. Optional |
| `KEY_AD_CHECK` | `off` to disable the automatic #ad check |
| `BLOB_READ_WRITE_TOKEN` | Vercel Blob, for receipt and Lounge photos |

### Connecting Shopify (new Dev Dashboard app)

Shopify no longer lets you make the old admin custom apps (the `shpat_` token). The new way:

1. Go to the Shopify **Dev Dashboard** → **Create app**.
2. Pick the scopes: `write_discounts`, `write_draft_orders`, `write_customers`,
   `write_store_credit_account_transactions`, `read_orders`.
3. **Release** that version.
4. **Install** the app on the laurelbathhouse store.
5. Open the app's **Settings** and copy the **Client ID** and **Client secret**.
6. In Vercel → Settings → Environment Variables, add `SHOPIFY_CLIENT_ID` and
   `SHOPIFY_CLIENT_SECRET` (keep `SHOPIFY_STORE_DOMAIN`). If an old `SHOPIFY_ADMIN_TOKEN` is
   still there it wins, so remove it to use the new app.
7. **Redeploy**, then open Back Room → **Check Shopify**. It should say "Signed in with the
   Dev Dashboard app" and show a ✓ for each scope.

The app gets its own token from Shopify (good for about a day) and renews it by itself.
If the check says Shopify turned down the client ID/secret, re-copy both values and make sure
the app is installed on the store. `shop_not_permitted` means the app and the store are not in
the same Dev Dashboard organization.

## 3. Migrations

- `drizzle/0009_the_key.sql` — first Key tables.
- `drizzle/0010_the_key_v2.sql` — the simplified program: held sales, code expiry / disable /
  rotate, gift box requests, The Lounge (posts, replies, reactions, flags, scheduled),
  quarterly bonus pools with your amount and the top-10 split. Drops the 2× and kicker
  columns and `key_pool_snapshots`.
- `drizzle/0011_key_approval_email.sql` — `key_invites` learns which waitlist application it
  came from (`waitlist_id`), how its approval email went (`email_status`, `email_error`,
  `emailed_at`) and what its link does at sign-up (`link_kind`, `link_note`,
  `clerk_invitation_id`, `clerk_invitation_url`). Adds only; existing waitlist invites are
  linked to their application.
- `drizzle/0016_key_scent_path.sql` — scent-first onboarding and Your path. See the section
  with that name for what it does and why it is safe.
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

**Change a creator's code** (Dec 2026): Back Room → Members & Keys → **Change code** gives a creator
who is already in a new word and main code. The old code, the old link, their per-post codes and the
old `/r/word` receipt link keep working and keep paying them, and nobody else can take the old word.
To stop the old code, disable it in Codes. Creators can't change it themselves once they are in.

Refunds: a refund takes back the commission and the bottles. If the sale was already paid,
it comes out of the creator's next earnings. If the sale was held, the refund is held with it.

## 5. Clerk

Creators sign up at `/key/sign-up`. Turn sign-ups on in Clerk, and remove the Clerk-level
allowlist if one is set. Waitlist approvals arrive there through a Clerk invitation (made by
the app with the Backend API; no setting to change, but `https://<your-domain>/key/sign-up`
must be a URL Clerk is willing to redirect to). The CRM is still team-only: middleware checks
`brand.config.ts → teamEmails` on every non-`/key` page and every API route. A creator login
that hits the CRM is sent to `/key`, or gets a 403 on API calls.

### Approving the waitlist

**Back Room → Waitlist → Approve** does this, in this order:

1. Makes that person's one-time Key link (works once, expires after 7 days) and marks them
   invited. This is saved first, so nothing below can lose it.
2. Asks Clerk for an invitation for the same email (Clerk's own email is turned off). This is
   what lets the emailed link count as proof of their address, so they are not sent a second
   "verification code" email. If Clerk says no, the link simply uses the normal sign-up.
3. Emails them: "You're approved. Here's what your Key opens." — the five things the Key opens,
   then one button, **Open your Key**. HTML and plain text, from the Gmail mailbox CLIFF NOTES
   already uses. The only figures in it are the link rate, the Ulta receipt rate and the
   in-store video bonus; "Terms apply." is always there.
4. Tells you what happened at the top of the page: **"Emailed to name@example.com"**, or
   **"Couldn't email — copy the link and send it yourself"** with the reason. The link and
   the copy button are always there. One more line appears only when it matters, for example
   "They'll be asked for a code when they make their login."

What the approved person does: taps **Open your Key** → makes a password (email already
filled in and already proven) → Pick your scent → "Here's your Code" → Your path → Home
(three steps). No pitch screen, no code email, and no "Create Your Profile" step: the handle
from their application is saved for them (they can fix it or add the other one on My Card).
A member's own "Share Key" link keeps the longer path: pitch screen, sign-up with a code,
then four steps (handles, scent, code, path).

- **Resend** makes a fresh link and emails that one. The earlier link stops working (and its
  Clerk invitation is cancelled), so there is always exactly one working link. Someone who
  opens the old email is told to open the latest one.
- A double tap makes one link and sends one email. Each link is emailed at most once.
- The email goes out when the three `GMAIL_*` values are set, `KEY_EMAIL` is not `off` and
  `MOCK` is not `1`. **`KEY_MOCK=1` does not stop it.** The Command Center shows
  "Approval email" and "No-code sign-up link" as live or mock with the other adapters, and
  the Waitlist page says so at the top when the email is off.
- The no-code link is only used on a link that was actually emailed. If the email fails and
  you send the link by hand, it goes back to the normal sign-up (with a code), because
  nothing proved the address.
- If the email already has a login, no invitation is made; they sign in instead.
- It never signs anyone in. Clerk still makes the login, and the one-time Key is still needed.
- The link in the email uses `KEY_APP_URL` if set, otherwise the address you are on when you
  tap Approve. On the live Vercel deployment, a one-off `…-xxxx.vercel.app` deployment address
  is swapped for the project's production address. Approve from the live site, not from a
  preview link.
- The app never logs the link, the Clerk invitation or the email.
- **Not yet proven against the real Clerk:** that `<SignUp />` takes the invitation and skips
  the code, and that this works on your Clerk plan and settings. Approve one address of your
  own and walk through it once. If it misbehaves, set `KEY_CLERK_INVITE=off`: everything else
  keeps working, with the code step back.

The waitlist form itself: pasting a TikTok or Instagram profile link into the handle box is
understood (the platform is picked from the link and it is cut down to the handle). Applying
again with the same email updates the handle and says so; if that email was already approved
it says to look for the Key email. A person you passed over ("Not now") who applies again
goes back to "new".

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

### The "your video is approved" email (Dec 29 2026)

- When you press **Approve** on an in-store video (Back Room → Posts), the creator gets one email:
  approved, the store, the amount, when it is paid, and three buttons to choose PayPal, Venmo or
  store credit (+25%). Each button opens `/key/payout` in their account with that option picked.
  They can also just reply with their PayPal email or Venmo @handle.
- **Replies come to you**: Reply-To is `KEY_ALERT_EMAIL`, else the first team email in
  `brand.config.ts` (the same address the owner alerts go to). Type what they reply with into
  **Paid by → Set it for them** on the video's row, on Members & Keys, or on Payouts.
- Sent **once per video**. Pressing Approve again or "Add the bonus line" never sends it again.
  The row shows "Approval email sent" or why it was not. No migration: the send is logged in the
  `events` table (`key.instore_approved_email`).
- **It will not send** when `MOCK=1`, `KEY_EMAIL=off`, or Gmail is not set. `KEY_MOCK=1` does not
  stop it (same as the approval email). A mail problem never fails or undoes the approval.
- "No payout method yet" = they are on the store-credit default and never chose. A choice saved
  from Dec 29 2026 on is stamped in `key_members.verified.payoutChosenAt` (no migration).

## 7. Payouts

- Nothing sends without you pressing **Approve & pay all**.
- Even then, money only moves when `KEY_PAYOUTS_LIVE=true` and the PayPal keys are set.
  Otherwise each item is recorded as "ready — pay by hand", and you tick "I paid this".
- Live: PayPal goes to the member's PayPal email; Venmo goes to their phone or @handle
  (PayPal Payouts with the Venmo wallet); store credit is issued in Shopify. A member with
  nothing on file stays "pay by hand". Each batch uses one fixed id with PayPal, so a retry
  can't pay twice. "Refresh PayPal status" pulls the per-person result.
- Quarterly bonus (the pot): it builds on its own; add a top-up on the Command Center if you
  want → approve after the quarter ends (this locks the pot and the split) → the top-5
  payouts join the batch from quarter end + 3 days.

### Quarter-end alert (email to you)

- **When:** the morning (8:00 am Pacific) of the day before a quarter's last day: Dec 30,
  Mar 30, Jun 29, Sep 29. One email per quarter.
- **What it says:** the quarter ends tomorrow at midnight Pacific; the pot right now (sales
  this quarter, the 5% slice, your top-up, the total); the current top 5 with Bottles Sold
  and each estimated share; how many members have sold a bottle; how many held sales and
  receipts are waiting on you; what to do after the close (open the Back Room, tap
  "Approve payout", it pays 3 days after the quarter ends); and a link to the Back Room.
  Plain text.
- **Who gets it:** `KEY_ALERT_EMAIL`, or the first team email if that is empty. Never a creator.
- **How it runs:** an Inngest schedule checks every morning and only acts on that one day.
  It needs Inngest connected (the same keys the other schedules use; new functions appear
  in Inngest after the next deploy syncs) and Gmail configured. It is sent from the Gmail
  account the app already uses.
- **Only once:** the schedule raises one event per quarter with a fixed id, so a retry or a
  repeat run cannot start a second send, and the app also notes each sent alert in its
  activity log and checks that note before sending. No new table.
- **It will not send** when `MOCK=1`, `KEY_EMAIL=off`, or Gmail is not set. `KEY_MOCK=1` does not stop it (same as the approval email).
  It does nothing and writes one log line (with no address in it).
- **See it now:** Command Center → the pot panel → "Send me a test alert". Same email with
  today's numbers, marked TEST, to the same address. It does not use up the real one. The
  "What's live" strip at the bottom shows "Quarter-end alert: on" or why it is off.

### New application alert (email to you)

- **When:** every time a creator applies at `/key/apply` and it is a new application: in line on
  the Waitlist, or started as a trial (no proofs). Applying again sends nothing.
- **What it says:** subject "New Creator Army application: @handle"; their name, email, handle
  and platform with a profile link, how many proofs they gave (0 to 3) and the sale post link if
  they pasted one (never the uploaded screenshots), trial yes or no, and a link to Back Room →
  Waitlist.
- **Who gets it:** `applyAlert.to` in `src/lib/key/config.ts` (david@un8brands.com), or
  `KEY_APPLY_ALERT_EMAIL` if set. `applyAlert.enabled: false` turns it off.
- **It never slows or breaks applying:** it is sent after the applicant's page has been answered
  (Next `after()`), through the same Gmail sender as the approval email. A failed send is
  counted and logged, and the applicant sees exactly the same screen.
- **It will not send** when `MOCK=1`, `KEY_EMAIL=off`, Gmail is not set, or in tests.
  `KEY_MOCK=1` does not stop it (same as the approval email).
- **Logs:** one line per application with the outcome (sent, failed, skipped), trial yes or no,
  the proof count and running counts. Never an address, a name, a handle or the email itself.

## 8. The Lounge

Built into the app as a feed (not live chat): posts with optional photo and Drop, key
reactions, replies one level deep, one pinned post, automatic posts (rank moves into the top
5, army milestones), and "Report", which pulls a post aside until you decide. A new Drop is
pinned automatically and lights the badge. "Send as alert" lights the badge and the Home
card — it does not send a push, text or email. Run it from **Back Room → The Lounge**.

## 9. Not built / good to know

- Drop page: "Ulta doors near you" (distance, stock) from the design needs store data we
  don't have. Left out.
- Drop Builder: "Budget cap", "Keys to release" and "Release near" are saved as notes. They
  don't cap payouts or send Keys. Commission and the store-credit bonus are program-wide.
- Onboarding: the "audience read" score and follower counts in the design are not built
  (no data source). The W-9 row on My Card is a reminder only.
- Waitlist approvals are emailed for you (see "Approving the waitlist"). Members still share
  their own Keys by hand from Share Key; the app does not email those.
- The approval email is covered by tests on what we build and how a failure is handled,
  never against Gmail itself. Approve one test address of your own first.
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

**This week only (Dec 27 2026 to Jan 3 2027, Sunday midnight Pacific): $250**, and the $250 also
covers running the video as an ad. It goes back to $200 by itself (`inStoreVideo.week` in config).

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

**Invite bonus: $50 cash, new customers only, no end date** (`inviteBonus` in config;
David's decisions, reworked Dec 8 2026).
- "Invite a creator. Get $50. When they're accepted and sell 1 bottle to a new customer."
  The headline, the one line, the Share Key steps and the terms line are all in
  `inviteBonus.copy` ("{amount}" is filled in from `bonusCents`). Home shows a black-and-gold
  banner under the tiles and actions, the round Invite action keeps its "$50" badge, the last
  onboarding step ("Your path") shows a small card, Share Key leads with it, and the approval
  email has one highlighted line.
- It counts when the invited creator's FIRST QUALIFYING sale happens: a laurelbathhouse.com
  order (link or code), credited, past the 3-day check, not refunded, to a buyer who had never
  ordered from Laurel Bath House before. If their first sale went to a repeat customer, a later
  sale to a new customer still counts. A qualifying sale before `startsOn` (Dec 6 2026) means no
  bonus (not retroactive). One per invited creator. House invites pay nobody.
- **New customer** is decided from the Shopify order and kept on the sale as one yes/no
  (`key_attributed_orders.new_customer`): the order webhook's own customer order count when it
  carries one (1 = new), otherwise a read-only Admin API lookup of the customer's earliest order
  (new = this order is their first; falls back to `numberOfOrders` <= 1). Shopify is only asked
  for a creator who was invited, while the offer is on. If it could not be asked then (mock
  mode, an error), the Back Room asks again (a few orders at a time) when you open the queue.
  Not known = does not count.
- **Ulta receipts do not count**: a receipt says nothing about the buyer's history, and the
  rule is new customers only.
- No end date: `endsOn: null`. To stop it, set `enabled: false`; the banner, badge and every
  line about it disappear on their own. Bonuses already earned are still paid.
- You: **Back Room → Posts → Invite bonuses**. Each row shows the inviter, the invited
  creator, the qualifying sale (with a "New customer" chip), and anything worth a second look
  (the buyer looks like either creator, it is their only sale, the two accounts share an email,
  payout account or address). A row found before Dec 8 under the old rule says so. Nothing is
  declined for you. There is no timer: rows are found when you open the queue, and when the
  inviter opens Share Key.
- Approving adds $50 to the inviter's next payout, paid exactly like the Quarterly Bonus: in
  the same batch on **Payouts** ("Approve & pay all"), by the inviter's payout method
  (PayPal/Venmo cash; store credit with the usual +25% for a member who chose store credit),
  and under the same rules (a refund after an earlier payout comes out of it first). Until that
  batch is sent it shows on the inviter's Home as "on the way". Bonuses approved before Dec 8 as
  flat store credit stay store credit.
- It is a bonus, not a sale: no Bottle Sold, no rank, nothing into the pot.
- Migration: `drizzle/0020_key_new_customer.sql` adds one nullable column, `new_customer`, to
  `key_attributed_orders`. Additive, can run twice, changes no existing row.

**The guide**: `/key/guide` ("What not to do"), linked from the last onboarding screen
("Your path"), Submit and My Card. All of its copy is in `src/lib/key/guide.ts`.

**Migrations**: `drizzle/0013_key_instore_videos.sql` creates one new table,
`key_instore_videos`, and two indexes. `drizzle/0014_key_invite_bonuses.sql` creates
`key_invite_bonuses` with its indexes and adds one nullable column, `buyer_flags`, to
`key_attributed_orders`. Both only add, can run twice, and change no existing row.

## 11. Scent-first onboarding and Your path

David's rule (Dec 2026). One path with three stops, shown the same way in onboarding, on
Home, on My Card, on The details and in the approval email:

1. **Pick your scent.** We send it.
2. **Sell 5 bottles.** Your VIP Ulta box unlocks.
3. **Film inside Ulta.** $200 per approved video. Only approved videos are paid. (Open from
   day one; the flow itself is on Submit, section 10.)

**What the creator does**

- Onboarding step "Pick your scent" replaces the gift box step: four scent cards, a ship-to
  address, Continue. "Not now" skips it; they can pick later from My Card until they have one.
  One scent per creator. They can change the pick until it is marked sent.
- The last onboarding screen is "Your path" (the three stops). The button there is "Enter the
  House". A waitlist approval sees three steps; a Share Key invitee sees four.
- Home shows a compact "Your path" strip under the top section. A tap opens `/key/path`, the
  same three stops in full. At 5 bottles the strip turns gold with "Claim your VIP box".
  Once the scent is on its way, the box is claimed and the in-store video is approved, the
  strip shrinks to one line.
- My Card has two rows: "Your scent" and "VIP Ulta box". The old "Signature scent" picker in
  the Ship to row is gone (the scent they pick is saved in its place).

**The rules, as built**

- The VIP Ulta box is the LBH TRAVELER GIFT BOX (5 traveler sprays + 1 stick fragrance). It
  unlocks at **5 lifetime Bottles Sold** (`path.vipBoxUnlockBottles` in
  `src/lib/key/config.ts`). The count is the leaderboard's: credited sales only (held ones do
  not count), net of refunds, Ulta receipts included.
- Claiming confirms the address and adds one request to "VIP boxes to send". The server
  checks the count at that moment, and the database allows one box per member, so a stale
  screen cannot open it early and a double tap cannot ask twice.
- Anyone who asked for the gift box before this change keeps it as a VIP box that is already
  theirs: it stays on the list (or stays "sent"), and they are never asked to unlock it.
- Changing the address on My Card also changes it on anything still waiting to ship.
- All of the words and numbers come from config through `src/lib/key/path.ts`. A test fails
  if a screen types in "5 bottles", "$200" or a rate.

**Back Room → Ship list** (the old "Gift boxes" page, same address)

- **Scents to send** and **VIP boxes to send**: member, what to send, address, the day they
  asked (Pacific), **Mark sent**. With Shopify in mock mode nothing is created in Shopify:
  ship from the list. When Shopify is live a "Create draft order" button appears, as before.
- **Sent**: everything marked sent.
- **This month's scents**: the four scents on "Pick your scent" (name, bottle picture, optional
  Shopify variant ID). Starts as Cannoli, E-Mochi, Not Vanilla, Pulse (from config). What you
  save replaces it for the next person; requests already made keep their scent.
- **Members & Keys** has a "VIP box" column: "3 of 5", "unlocked", "asked" or "sent".

**Migration**: `drizzle/0016_key_scent_path.sql`. `key_gift_box_requests` gets `kind`
(default `vip_box`, so every existing row becomes a VIP box request), `scent` and
`scent_variant_id`; the unique index on member becomes unique on member + kind (the new one
is created first, then the old index is dropped; an index holds no data); and a new, empty
table `key_month_scents` is created. It only touches `key_*` tables, deletes and rewrites no
row, and can run twice. Its journal `when` is later than 0013 and 0014 on purpose: drizzle
skips a migration whose `when` is older than the newest one already applied, so any
migration added after this one needs a later `when` again. Like 0013 and 0014 it is written by hand
and has no snapshot file (`drizzle/meta` snapshots stop at 0011), so `npm run db:generate`
would currently try to re-create these tables and columns: keep writing migrations by hand,
or bring the snapshot up to date first.

**Bottle pictures**: `public/key/scents/` (four files copied from the website's
`public/lp/ulta-v2/` set). Nothing is loaded from another site.

## 12. Audience check on the Waitlist (Dec 26 2026)

A daily Claude scheduled run screens TikTok creators for comment pods (UGC creators commenting
on each other's posts) and posts one rating per handle. Each Waitlist card shows it under the
proof badge: 🟢 Real · 🟡 Mixed · 🔴 Likely pod · ⚪ Couldn't check, with a short reason; tap it
for the details and the check date (Pacific). No check yet = "Audience: not checked yet".

- **Env**: `KEY_AUDIENCE_TOKEN` (any long random string) in Vercel. Unset = both routes answer 503.
- `GET /api/key/audience-checks/unrated` (Bearer token) → `{ ok, applicants: [{ waitlistId,
  tiktokHandle, appliedAt }] }`: Waitlist applicants still waiting for a decision with a TikTok
  handle and no check, or one older than 30 days. No email or name.
- `POST /api/key/audience-checks` (Bearer token) with `{ checks: [{ handle, platform?, rating:
  green|yellow|red|unknown, reason, details?, source?, checkedAt? }] }` (1–50) → `{ ok, received,
  saved, inserted, updated }`. Upserts by platform + handle (lowercase, no @).
- Both routes skip Clerk in `src/middleware.ts`; the token is the only gate.
- **Migration**: `drizzle/0023_key_audience_checks.sql` creates one new, empty table,
  `key_audience_checks`, and its unique index. Only adds, can run twice, changes no existing row.
  Written by hand with a later journal `when`, like the others.

## Checks

`npm run typecheck` · `npm test` · `npm run build` (the build needs a Clerk publishable
key, as before).

## 13. Ad rights (Dec 27 2026)

Back Room → Posts: every post with a link has **Buy ad rights** and a price box (starts at $100;
`KEY_CONFIG.adRights`). The creator sees the offer on Home and My posts, ticks the terms, pastes a
link to the video file and accepts, or says no. David opens the file and presses **File is good**:
the price joins their earnings (payable in the next batch he signs off) and the 12 months start.
He can ask for a new file, or take an offer back before it is accepted. No email is sent.

- The exact terms are saved on each offer. Wording lives in `adRightsTerms` (`src/lib/key/ad-rights.ts`).
- **Migration**: `drizzle/0024_key_ad_rights.sql` creates one new, empty table, `key_ad_rights`. Only adds, can run twice.

## 14. Endcap week (Dec 28 2026)

Ulta put Laurel Bath House endcaps in 76 stores. David emails creators a personal **fast pass**;
they sign in with that email and are straight in.

- **One end date**: `KEY_CONFIG.inStoreVideo.week.endsAt`. The countdown, the $250, the ad terms,
  the 24-hour answer / paid-1-day-after-approval timing and the pass links (plus
  `KEY_CONFIG.endcap.passGraceDays`) all read it. After it, the normal $200 terms come back.
- **Endcap stores**: `src/lib/key/endcap-doors.ts` (store numbers from Ulta's POG export; every one is
  on the door list). Finder: `/key/endcaps` (linked from Home, the in-store video step and the pass).
- **Fast pass**: Back Room → **Endcap passes**: paste emails, get `email,link` (copy or CSV). Nothing
  is emailed or saved. Links are HMAC-signed with a key derived from `CLERK_SECRET_KEY`. Opening
  one and signing in with that email approves them through the normal paths (their application's
  approval, or a house Key) and skips onboarding. Another email is turned away.
- **In-store video step**: post link or uploaded video (mp4/mov, 200 MB, private Blob store under
  `key-instore/<member id>/`; token route `/key/upload/instore`). The team plays it from Back Room →
  Posts via `/key/video/…`. During the week a ticked ad-terms box is required (checked on the server);
  the terms text, version, time and the creator's own link (for the ad's URL) are saved.
- **Migration**: `drizzle/0025_key_endcap_week.sql` adds six empty, nullable columns to
  `key_instore_videos`. Only adds, can run twice, changes no existing row.

## 15. End cap refunds (Dec 30 2026)

Back Room → **Refunds**: customers (not Key members) who sent a photo of the Ulta end cap and get
their money back by PayPal or Venmo. Kept apart from creator payouts: own tables, own PayPal
batches, no link to members, sales or commissions. Amounts are paid exactly as typed (no tax math).

- **Add**: one person, or paste rows (tabs or commas). Columns: name, amount, items, store, date
  received, photo approved, PayPal or Venmo, email / phone / @handle, email thread ID. The thread ID
  is unique: the same one is skipped, even if it was removed. One refund can be at most $1,000
  (`REFUND_MAX_CENTS`, a typo guard).
- **Ready** = photo approved date + working PayPal/Venmo details. Anything missing = it waits.
- **Pay**: the gold button opens a list of every name, amount and destination; the second press sends
  Venmo and PayPal together in one batch, from the PayPal balance. If anything on that list changed since, nothing is sent. Same switch as creator
  payouts (`KEY_PAYOUTS_LIVE=true` + PayPal keys): if payouts are live, **this page is live too**.
- **Check PayPal** = PayPal gave no clear answer, so it may or may not have gone out. Nobody in it can be
  paid again until you type the PayPal batch number (it is checked against ours), or tick that it is
  not there (10 minutes later at the earliest). Nothing goes back to Ready by itself.
- **Not claimed yet** can't be paid another way: they may still claim it. PayPal returns it after 30 days.
- Wording: `REFUND_BATCH_HEADER` and `REFUND_NOTE` in `src/lib/key/adapters/refund-payouts.ts`.
- Rules `refunds.ts`, database and paying `refund-service.ts`, tests `tests/key-refunds*.test.ts`.
- **Migration**: `drizzle/0027_key_refunds.sql` creates two new, empty tables, `key_refund_batches` and
  `key_refunds`. Only adds, can run twice, changes no existing row.
