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
`TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN` so orders, buyer emails, and
processed webhook event IDs survive restarts. `DATA_FILE` is a local
single-instance fallback only.

## Secrets

Names only in `.env.example`. Real values go from the dashboard into
Render's secret store. Never commit them.

A file named ` .env` (leading space) is committed on `main` in this repo.
This packaging pass did not open, print, copy, or modify it. The owner
should check it.

## Cost

Proposal generation is deterministic and local. Expected per-order AI cost:
US$0. Stripe, Turso and Resend stay on free tiers until volume exceeds
those plans. No paid model API is called.

## Remaining owner steps

1. Confirm Stripe product/price mode and put keys on the host.
2. Register the webhook in test mode first.
3. Verify one Resend domain.
4. Replace the refund-policy placeholder.
5. Check the committed ` .env` file on main.
