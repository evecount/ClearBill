# ClearBill packaged hosting

Nothing in this pass is deployed. Hosting target from the integration spec:
Render free tier, Turso free tier, Resend free tier.

## Render

- Root directory: `packaged`
- Runtime: Node 24
- Start command: `npm start`
- Health check: `GET /api/health`

The existing Next.js app at the repo root is a separate service. Do not
point Render at the repo root for this packaged product.

## Persistence

Render free-tier spin-downs lose in-memory orders. Set both
`TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN` so orders, buyer emails,
processed webhook event IDs, and generated proposals survive restarts.
`DATA_FILE` is a local single-instance fallback only.

## Secrets

Names only in `.env.example`. Real values go from the dashboard into
Render's secret store. Never commit them.

A file named ` .env` (leading space) is committed on `main` in this repo.
This packaging pass did not open, print, copy, or modify it. The owner
should check it.

## Cost

Preview uses a local rewrite. Expected preview model cost: US$0.

Paid AI, when configured, is one capped call per order (cached after
success). Using Gemini Flash-class rates of US$0.30 / 1M input tokens and
US$2.50 / 1M output tokens, a capped call of about 1,600 input tokens and
700 output tokens is about **US$0.002 per paid order**. A retry after
failure is another call of the same size. Unpaid visitors never call the
model.

If the AI adapter is unset, paid generation uses the deterministic rewrite.
That path is quality-gated and will not sell a verbatim echo of the brief.
It is still a template rewrite, not a human writer. Set
`CLEARBILL_REQUIRE_AI=1` in production if that weaker path must not be sold.

Stripe, Turso and Resend stay on free tiers until volume exceeds those
plans.

## Remaining owner steps

1. Confirm Stripe product/price mode and put keys on the host.
2. Register the webhook in test mode first.
3. Verify one Resend domain.
4. Set AI adapter env vars, and `CLEARBILL_REQUIRE_AI=1` if required.
5. Replace the refund-policy placeholder.
6. Check the committed ` .env` file on main.
