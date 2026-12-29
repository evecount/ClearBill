# ClearBill packaging report, 29 Dec 2026

Local build only, in `packaged/`. Nothing merged, deployed, published, or
charged. No real Stripe objects, webhooks, keys, or payments. No secret
values. Test fixtures are obviously fake. The existing Next.js app was
left untouched. No paid model API was called.

A packaged `muse-*` branch did not exist, so this started from `main`.

## What is built

**Proposal core (`src/core/`)**
- Validates brief (40-4000 chars), the freelancer's price, optional names
  and currency.
- Deterministic rewrite in the freelancer's voice: a proper summary,
  deduplicated deliverables, timeline from dates/durations found in the
  brief, investment equal to the entered price only.
- Quality gate refuses verbatim echo of the brief.
- Never invents prices, tiers, rates, credentials, contracts, dates, or
  legal terms.
- Free preview: rewritten summary and first deliverable only.
- Downloadable HTML with escaped text.

**AI adapter (`src/server/ai.mjs`)**
- Optional, env-configured, OpenAI-compatible chat completions.
- Preview never calls it.
- Paid output is sanitized: invented dates dropped, price forced to the
  entered figure, echo rejected.
- Successful paid proposals are cached so a download does not bill again.
- Caps: brief 4000 chars, 700 output tokens default, 15s timeout.
- Estimated cost at Gemini Flash-class rates: about US$0.002 per paid order.

**No-AI path**
- Still available. It rewrites, it does not paste the brief.
- Quality is template-level: good on briefs with clear asks, thinner on
  rambling notes. Production can set `CLEARBILL_REQUIRE_AI=1` so this path
  is not sold.

**Stripe and delivery (`src/server/`)**
- Checkout Session, `mode=payment`, US$9, quantity 1, server-chosen price.
- Metadata carries `orderId` only.
- Signature-verified webhook, idempotent by event id, amount/currency
  check, full refund revokes, partial refund does not.
- HMAC-signed download email through Resend (fake in tests).
- Turso / file / memory stores.
- Paid generation failure can be retried without paying again.

## Tested

`npm test`: 29/29 pass. Covers rewrite quality, caps, checkout, webhook
verification, idempotency, email delivery, refund revocation, retry, and
stubbed AI.

Not tested: real Stripe, real Resend, real Turso, real model APIs, live
buyers.

## Owner checks

- Refund policy placeholder is still in the frontend.
- Confirm live vs test mode for `prod_VtiwR1Lv3wezp2` /
  `price_1UrvULJX7P4FcFtYkcVW6yns`.
- A file named ` .env` (leading space) is committed on main. This pass did
  not open it. The owner should check it.
