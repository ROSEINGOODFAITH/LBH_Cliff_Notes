# The Key — setup

Starter build of the creator army app inside CLIFF NOTES. Creator screens live at `/key`,
your admin at `/key-admin` (team allowlist only). Every program number is a placeholder in
`src/lib/key/config.ts`.

## Heads-up before you push

`vercel.json` runs `npm run db:migrate && npm run build` on every deploy. Pushing this
branch **will apply migration `drizzle/0009_the_key.sql` to whatever database Vercel points
at.** It only creates new `key_*` tables — it doesn't change or drop anything that exists.

## 1. Env vars (Vercel → Settings → Environment Variables)

| Var | Needed for | If missing |
|---|---|---|
| `SHOPIFY_WEBHOOK_SECRET` | Verifying Shopify order/refund webhooks | Webhook returns 503, so no sales get attributed |
| `BLOB_READ_WRITE_TOKEN` | Saving Ulta receipt photos (Vercel Blob) | Mock storage: the photo isn't kept, but the receipt row is |
| `KEY_LOUNGE_URL` | The Lounge button on Home | Falls back to a placeholder URL |
| `KEY_MOCK` | `1` forces every adapter into mock mode | Off |
| `INNGEST_EVENT_KEY` / `INNGEST_SIGNING_KEY` | Already set. Webhooks go through Inngest when present | Webhooks are processed inline |

## 2. Migrations

- New: `drizzle/0009_the_key.sql` (`key_members`, `key_invites`, `key_waitlist`, `key_links`,
  `key_posts`, `key_drops`, `key_attributed_orders`, `key_receipts`, `key_payouts`,
  `key_payout_batches`, `key_pool_snapshots`).
- Apply with `npm run db:migrate`, or let the Vercel build do it (see heads-up above).
- Note: `drizzle/meta` has no snapshot for 0007, so drizzle-kit re-emitted the 0007
  `flow_*` statements. I removed them from 0009 by hand. The 0009 snapshot is correct, and
  future `db:generate` runs come out clean.

## 3. Shopify webhooks (Settings → Notifications → Webhooks, JSON)

- **Order payment** (`orders/paid`) → `https://<your-domain>/api/webhooks/shopify/key`
- **Refund create** (`refunds/create`) → same URL
- Copy the signing secret into `SHOPIFY_WEBHOOK_SECRET`.
- Matching order: discount code first (`JULES`, `JULES3`, or an existing CRM affiliate code
  that's linked to a member), then the vanity cookie. The storefront has to write the visited
  link into a cart attribute, `lbh_key` = `jules` or `jules/3`, or add `?ref=jules` to the
  landing URL.

## 4. Clerk

Creators sign up at `/key/sign-up`. Turn sign-ups on in Clerk, and remove the Clerk-level
allowlist if one is set. The CRM is still team-only: middleware checks
`brand.config.ts → teamEmails` on every non-`/key` page and every API route. A creator login
that hits the CRM is sent to `/key`, or gets a 403 on API calls.

## 5. Storefront (Hydrogen) — not in this repo

- `laurelbathhouse.com/[word]` and `/[word]/[n]` need to apply the code (e.g. redirect to
  `/discount/JULES3?redirect=/`) and set the `lbh_key` cart attribute.
- Create the Shopify discount codes (10% shopper discount) for each member/post code.
  **Not automated yet.** The app never writes to Shopify.

## What's stubbed or mocked

- **Payouts**: "Approve & pay all" creates the batch and payout records and marks those sales
  paid. The PayPal/Venmo/store-credit send is a stub (`src/lib/key/adapters.ts`). Every item
  is marked `skipped` with a note, so you pay by hand.
- **Receipt OCR**: stub that returns nothing, so the shopper's typed fields are used. Receipts
  missing details go to review.
- **Receipt storage**: Vercel Blob when the token is set, otherwise an in-memory mock.
- **#ad check**: set by hand in the admin post queue (no auto-detection).
- **Verified chips** on My Card: email is verified. TikTok/IG verification isn't built yet.
- **Shopify discount-code creation** for vanity/post codes: not built.
- **Big Win Pool**: display and ledger only. It never pays.

## Rules (all in `src/lib/key/config.ts`, all placeholders)

15% commission on net sales. Ulta receipts pay 1× cash and count 2× Bottles Sold. 10%
shopper discount. Army Bonus Pool is 5% of quarterly army net, split by Bottles Sold share,
and pays about 15 days after quarter end once you approve it. Big Win ladder: 15k→1%,
40k→2%, 75k→3%, 125k→4%, 200k→5% (cap 5%). Each member gets 3 Keys. Invite links are single
use and expire in 7 days. Inviter kicker is 10% for 90 days, capped at $250 per invite, one
level only. 3 fresh Keys at 40 Bottles Sold. Store credit pays +25%. Receipts auto-approve
at or under $60. 3-day pending hold.

## Checks

`npm run typecheck` · `npm test` (151 passing) · `npm run build` (needs a Clerk publishable
key at build time, as before)
