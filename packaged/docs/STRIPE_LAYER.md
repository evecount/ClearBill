# ClearBill server and Stripe layer

One reusable shape for Eve Count single-use tools: **Checkout Session +
signature-verified webhook + confirmed-payment fulfilment + HMAC-signed
download email + Turso persistence**. One-time payment only. There is no
subscription code anywhere in this layer.

Node 24 ESM, zero npm dependencies (`node:http`, `node:crypto`, global
`fetch`). Stripe, Turso and Resend are called over HTTP; fetch is
injectable, which is how the tests run with no network and no live keys.

Nothing here has been deployed. No Stripe webhook has been registered and
no real email has been sent. Dashboard steps below are for later, test
mode first, and only with Gwen's go.

## Architecture

```
browser ── POST /api/preview ──────────────► first scope item only, rate limited
        ── POST /api/checkout {answers} ───► validate
                                              → order (US$9)
                                              → Stripe Checkout Session
                                              ◄─ {orderId, amountUsd,
                                                  checkoutUrl, accessToken}
        ── (pays on Stripe's hosted page)
Stripe  ── POST /api/stripe/webhook ───────► verify signature → mark paid
                                              → email HMAC download link
browser ── GET /api/order-status (Bearer) ─► poll until paid
        ── GET /api/proposal  (Bearer) ────► full proposal, generated server-side
        ── GET /api/proposal.html (Bearer) ► downloadable HTML
        ── GET /?orderId=&sig=             ► emailed signed link opens the proposal
        ── GET /api/download  (?orderId&sig)► HTML while the order is paid
        ── POST /api/proposal/retry        ► regenerate after a paid failure
```

Rules the code enforces:

- **Paid generation is server-side only.** Answers are stored on the server
  at checkout time. Stripe receives the `orderId` and nothing else about
  the buyer. The proposal is generated from the stored answers on each
  authorised request.
- **One active price.** Checkout uses `STRIPE_PRICE_CLEARBILL` at
  `CLEARBILL_AMOUNT_CENTS` (default 900, USD). The browser never names a
  price. Quantity 1. Promo codes are forced off. Payment methods are left
  to the Stripe Dashboard.
- **The freelancer's price is not the Stripe price.** The US$9 charge is
  for ClearBill. The proposal shows only the figure the freelancer typed.
- **Entitlement token.** 32 random bytes, returned once at checkout, stored
  only as a SHA-256 hash, and inactive until a verified webhook marks the
  order paid. It never appears in the Stripe success URL or in Stripe
  metadata. A full refund revokes it.
- **Webhook trust.** Path `POST /api/stripe/webhook`. Raw body,
  `Stripe-Signature` HMAC SHA-256 over `<timestamp>.<body>`, 5-minute
  timestamp tolerance, timing-safe compare. Idempotent by event id.
  `checkout.session.completed` and `checkout.session.async_payment_succeeded`
  grant only when `payment_status` is `paid`, the session matches the
  order, and the amount/currency Stripe reports match what the order was
  priced at. Also handled: `checkout.session.expired`, `charge.refunded`
  (full refund revokes; a partial refund does not),
  `payment_intent.payment_failed` (recorded; the buyer may still retry).
- **Delivery.** After confirmed payment the server reads the buyer email
  from the completed Checkout Session and, when Resend is configured,
  emails an HMAC-signed link. The signature is over the order ID only.
  The link stops working after a full refund. A mail failure does not
  undo a verified payment.
- **Retry after payment.** If generation fails after payment, the order
  stays paid. `POST /api/proposal/retry` rebuilds the proposal with the
  same token. No second charge.
- **Persistence.** Turso HTTP store when `TURSO_DATABASE_URL` and
  `TURSO_AUTH_TOKEN` are set. JSON file store and in-memory store remain
  for local use and tests.
- **Abuse surface.** Per-IP rate limits on preview, checkout and signed
  download, 32 KB JSON body cap, brief capped at 4000 characters, no CORS.

### Files

| File | What |
|---|---|
| `src/server/app.mjs` | `createApp({store, stripe, core, config, now, fetchImpl})` → request handler. |
| `src/server/main.mjs` | Entry point: Turso/file/memory store, listens on `PORT`. |
| `src/server/store.mjs` | In-memory, JSON file, and Turso HTTP stores. |
| `src/server/stripe.mjs` | REST client (injectable fetch) + webhook signature verification. |
| `src/server/email.mjs` | HMAC download links + optional Resend send. |
| `src/server/config.mjs` | Env names, defaults, missing-env check. |
| `test/server.test.mjs` | Fake core, fake Stripe, fake Resend, fake Turso. |

## Environment (names only)

See `.env.example`. Real values belong in the hosting provider's secret
store, never in git, chat, or the browser.

- `STRIPE_SECRET_KEY`
- `STRIPE_WEBHOOK_SECRET`
- `STRIPE_PRICE_CLEARBILL`: active US$9 one-time price ID
- `CLEARBILL_AMOUNT_CENTS`: must match that price; default 900
- `PUBLIC_BASE_URL`
- `TURSO_DATABASE_URL`
- `TURSO_AUTH_TOKEN`
- `RESEND_API_KEY`
- `EMAIL_FROM`
- `DOWNLOAD_LINK_SECRET`
- `PORT`, `DATA_FILE`, `TRUST_PROXY`
- Optional AI: `AI_API_URL`, `AI_API_KEY`, `AI_MODEL`,
  `AI_MAX_OUTPUT_TOKENS`, `AI_TIMEOUT_MS`, `CLEARBILL_REQUIRE_AI`

## Stripe dashboard setup, later (test mode first)

Do all of this in **test mode** first. Do not register a live webhook,
switch a deployment to live keys, or take a real payment without Gwen's go.

1. **Product.** Use the existing ClearBill product `prod_VtiwR1Lv3wezp2`
   and price `price_1UrvULJX7P4FcFtYkcVW6yns` (US$9.00, USD, one-time).
   Confirm the live/test mode before copying IDs into the host.
2. **Checkout settings.** Confirm promotion codes stay off. Do not
   hard-code `payment_method_types`.
3. **Webhook endpoint.** URL `https://<public origin>/api/stripe/webhook`.
   Subscribe to: `checkout.session.completed`,
   `checkout.session.async_payment_succeeded`, `checkout.session.expired`,
   `charge.refunded`, `payment_intent.payment_failed`. This coding pass
   does **not** register that endpoint.
4. **Keys.** Secret key into `STRIPE_SECRET_KEY` on the server only.
5. **Email.** Verify one Resend domain (Gwen's step).
6. **Prove it in test mode before live.**

## Honest limits

- **Webhook is not registered** in this pass. Tests use locally signed
  events and fake Stripe/Resend/Turso.
- **Email needs a verified domain.**
- **JSON file store is single instance.** Prefer Turso on Render free tier.
- **Refund-policy wording is unresolved.** The frontend leaves a marked
  placeholder for the owner.
- **Not proven against real Stripe or real Resend.**
