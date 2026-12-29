# ClearBill frontend

Static, no build step, no external assets or CDN. The server serves
`public/` and answers the API on the same origin.

| File | What it is |
| --- | --- |
| `public/index.html` | Hero, brief form, free preview, order status, paid proposal, legal dialog. |
| `public/styles.css` | Light mode only. ClearBill blue `#2E4266`, purple accent `#6C46D1`, background `#EAEFF5`. |
| `public/app.js` | Form, API calls, rendering. No proposal generation in client code. |

## Flow

1. **Hero.** Promise, three steps, honest card, US$9 one-time.
2. **Form.** Brief, the freelancer's price, optional currency and names.
   One button: **Make the proposal**.
3. **Free preview.** Title, rewritten summary, first deliverable, the entered
   price, visible gaps. Full scope and timeline stay locked.
4. **Checkout.** Stores `{orderId, accessToken}` in `localStorage`, then
   redirects to Stripe.
5. **Return.** Polls order status, then shows the paid proposal.
6. **Paid proposal.** Full rewritten scope, timeline, entered price, gaps,
   HTML download, print, private re-download link. If generation failed, a
   retry button rebuilds without paying again.
7. **Legal.** Disclaimer, Terms, and a refund placeholder for the owner.

API strings are inserted as text, never HTML.
