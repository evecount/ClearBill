# ClearBill packaging report, 29 Dec 2026

Local build only, in `packaged/`. Nothing merged, deployed, published, or
charged. No real Stripe objects, webhooks, keys, or payments. No secret
values. Test fixtures are obviously fake. The existing Next.js app was
left untouched.

A packaged `muse-*` branch did not exist, so this started from `main`.

## What is built

**Proposal core (`src/core/`)**
- Validates brief (40-4000 chars), the freelancer's price, optional names
  and currency.
- Deterministic proposal: summary, scope from the brief, timeline from
  dates/durations in the brief plus visible gaps, investment equal to the
  entered price only.
- Never invents prices, tiers, rates, credentials, contracts, or legal
  terms.
- Free preview: first scope item only.
- Downloadable HTML with escaped brief text.
- No AI. Per-order generation cost: US$0.

**Stripe and delivery (`src/server/`)**
- Checkout Session, `mode=payment`, US$9, quantity 1, server-chosen price.
- Metadata carries `orderId` only.
- Signature-verified webhook, idempotent by event id, amount/currency
  check, full refund revokes, partial refund does not.
- HMAC-signed download email through Resend (fake in tests).
- Turso / file / memory stores.
- Paid generation failure can be retried without paying again.

## Tested

`npm test`: 24/24 pass. Covers generation, caps, checkout, webhook
verification, idempotency, email delivery, refund revocation, and retry.

Not tested: real Stripe, real Resend, real Turso, live buyers.

## Owner checks

- Refund policy placeholder is still in the frontend.
- Confirm live vs test mode for `prod_VtiwR1Lv3wezp2` /
  `price_1UrvULJX7P4FcFtYkcVW6yns`.
- A file named ` .env` (leading space) is committed on main. This pass did
  not open it. The owner should check it.
