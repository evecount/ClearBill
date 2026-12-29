# ClearBill packaged: paste a brief, get a proposal

One-time ClearBill tool for a freelancer or consultant. Paste a messy
client brief, enter your own price, tap **Make the proposal**. You get a
clean, structured, downloadable proposal with scope and timeline.

**Not launched.** No deploy, no public push, no live webhook. The existing
Next.js ClearBill app in the repo root is unchanged.

## Run locally

Node 24, zero npm dependencies, nothing to install.

```sh
cd packaged
npm test          # core + server + AI stub + integration
npm start         # http://localhost:3000, preview works, checkout 503s
                  # clearly until Stripe env vars are set (names in .env.example)
```

Set `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN` for persistent orders, or
`DATA_FILE` for a local JSON store. Without either, orders are in memory
only. Download email is skipped until `RESEND_API_KEY`, `EMAIL_FROM` and
`DOWNLOAD_LINK_SECRET` are set.

Preview always uses the deterministic rewrite, so unpaid visitors cannot
run up model cost. Paid proposals use the AI adapter when `AI_API_URL`,
`AI_API_KEY` and `AI_MODEL` are set. Set `CLEARBILL_REQUIRE_AI=1` in
production if paid output must go through that adapter.

## Render

Root directory: `packaged`. Start command: `npm start`. Node 24.

## Shape

- `src/core/` validation, freelancer-voice rewrite, free preview, HTML download.
- `src/server/` one Node service plus a capped AI adapter.
- `public/` brief form, free preview, paid proposal, print stylesheet.
- `docs/` STRIPE_LAYER, FRONTEND, HOSTING.

Price: US$9 one-time. Existing Stripe product `prod_VtiwR1Lv3wezp2`,
price `price_1UrvULJX7P4FcFtYkcVW6yns`. Confirm live/test mode before
copying IDs into the host.

The proposal uses only the price the freelancer entered. It never invents
prices, tiers, rates, credentials, contracts, dates, or legal terms. Gaps
stay visible for the freelancer to fill.

Start with `docs/STRIPE_LAYER.md` for checkout, webhook events, env var
names, and the decisions still left open.
