// End-to-end local integration: real core + real server + fake Stripe fetch.
// No network beyond localhost, no real secrets.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createHmac } from 'node:crypto';
import * as core from '../src/core/index.mjs';
import { createApp } from '../src/server/app.mjs';
import { createMemoryStore } from '../src/server/store.mjs';
import { createStripeClient } from '../src/server/stripe.mjs';
import { signDownloadToken } from '../src/server/email.mjs';

const SECRET = 'whsec_fake_integration_only';
const DOWNLOAD_SECRET = 'download_fake_integration_only';
const answers = {
  brief: [
    'Need a landing page and a simple booking form for the studio.',
    '- Rewrite the homepage copy',
    '- Add a booking form',
    '- Launch in 3 weeks',
    'Please start after 12 January.',
  ].join('\n'),
  price: 2500,
  currency: 'SGD',
  freelancerName: 'Alex Chen',
  businessName: 'Chen Studio',
  clientName: 'North Studio',
};

test('real preview -> checkout -> signed webhook -> proposal + HTML + signed download', async () => {
  const clock = { t: 1_800_000_000_000 };
  const stripeCalls = [];
  const resendCalls = [];
  const fakeFetch = async (url, init) => {
    if (String(url).includes('api.resend.com')) {
      resendCalls.push(JSON.parse(init.body));
      return new Response(JSON.stringify({ id: 'email_fake_int' }),
        { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    stripeCalls.push({ url, init });
    return new Response(JSON.stringify({ id: 'cs_fake_int', url: 'https://checkout.stripe.test/int' }),
      { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  const store = createMemoryStore();
  const handler = createApp({
    store, core, now: () => clock.t, fetchImpl: fakeFetch,
    log: { warn() {}, error() {} },
    config: {
      stripeSecretKey: 'sk_test_fake_only', stripeWebhookSecret: SECRET,
      priceClearbill: 'price_fake_clearbill',
      publicBaseUrl: 'https://example.test', downloadLinkSecret: DOWNLOAD_SECRET,
      resendApiKey: 're_fake_only', emailFrom: 'ClearBill <noreply@example.test>',
      amountCents: 900,
    },
    stripe: createStripeClient({ secretKey: 'sk_test_fake_only', fetchImpl: fakeFetch }),
  });
  const server = createServer(handler);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = (path, body, headers = {}) => fetch(base + path, {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
  try {
    const home = await (await fetch(base + '/')).text();
    assert.match(home, /ClearBill/);
    assert.match(home, /Make the proposal/);
    assert.match(home, /US\$9 one-time/);
    const js = await (await fetch(base + '/app.js')).text();
    assert.ok(!js.includes('generateProposal'), 'proposal generator leaked to client');

    const preview = await (await post('/api/preview', { answers })).json();
    assert.equal(preview.preview.scopePreview.length, 1);
    assert.ok(preview.preview.scopeCount >= 1);
    assert.equal(preview.preview.timelineLocked, true);
    assert.equal(preview.preview.investmentDisplay, 'SGD 2500');
    assert.equal(preview.preview.scope, undefined);
    assert.match(preview.preview.summary, /^I will deliver /);
    assert.equal(preview.preview.summary.includes('Need a landing page and a simple booking form'), false);
    assert.equal(/^Need a landing page/i.test(preview.preview.scopePreview[0]), false);

    const tooShort = await post('/api/checkout', { answers: { ...answers, brief: 'short' } });
    assert.equal(tooShort.status, 400);
    assert.equal(stripeCalls.length, 0);

    const co = await (await post('/api/checkout', { answers })).json();
    assert.equal(co.amountUsd, 9);
    assert.equal(co.amountCents, 900);
    const form = new URLSearchParams(stripeCalls[0].init.body);
    assert.equal(form.get('line_items[0][price]'), 'price_fake_clearbill');
    assert.ok(!stripeCalls[0].init.body.includes('booking form'));
    assert.equal((await fetch(base + '/api/proposal', { headers: { Authorization: `Bearer ${co.accessToken}` } })).status, 402);

    const order = await store.getOrder(co.orderId);
    const event = { id: 'evt_fake_int_1', type: 'checkout.session.completed', data: { object: {
      id: order.checkoutSessionId, client_reference_id: order.id, metadata: { orderId: order.id },
      payment_status: 'paid', payment_intent: 'pi_fake_int', amount_total: 900, currency: 'usd',
      customer_details: { email: 'buyer@example.test' },
    } } };
    const raw = JSON.stringify(event);
    const t = Math.floor(clock.t / 1000);
    const sig = createHmac('sha256', SECRET).update(`${t}.${raw}`).digest('hex');
    assert.equal((await post('/api/stripe/webhook', raw, { 'Stripe-Signature': `t=${t},v1=${sig}` })).status, 200);
    assert.equal((await post('/api/stripe/webhook', raw, { 'Stripe-Signature': `t=${t},v1=${sig}` })).status, 200);
    assert.equal(resendCalls.length, 1);

    const paid = await (await fetch(base + '/api/proposal', { headers: { Authorization: `Bearer ${co.accessToken}` } })).json();
    assert.equal(paid.proposal.investment.display, 'SGD 2500');
    assert.match(paid.proposal.summary, /^I will deliver /);
    assert.ok(paid.proposal.scope.length >= 2);
    assert.ok(paid.proposal.scope.every((item) => !/^Need a /i.test(item)));
    assert.ok(paid.proposal.timeline.length >= 2);
    assert.ok(paid.proposal.gaps.includes('[Your credentials]'));
    assert.equal(paid.proposal.briefRestated, undefined);
    const htmlRes = await fetch(base + '/api/proposal.html', { headers: { Authorization: `Bearer ${co.accessToken}` } });
    const html = await htmlRes.text();
    assert.match(html, /SGD 2500/);
    assert.match(htmlRes.headers.get('content-disposition'), /clearbill-proposal\.html/);

    const downloadSig = signDownloadToken(co.orderId, DOWNLOAD_SECRET);
    const signed = await fetch(`${base}/api/download/proposal?orderId=${encodeURIComponent(co.orderId)}&sig=${encodeURIComponent(downloadSig)}`);
    assert.equal(signed.status, 200);
    assert.equal((await signed.json()).proposal.investment.amount, 2500);

    const refund = { id: 'evt_fake_int_refund', type: 'charge.refunded', data: { object: {
      payment_intent: 'pi_fake_int', refunded: true, amount: 900, amount_refunded: 900,
    } } };
    const refundRaw = JSON.stringify(refund);
    const refundSig = createHmac('sha256', SECRET).update(`${t}.${refundRaw}`).digest('hex');
    assert.equal((await post('/api/stripe/webhook', refundRaw, { 'Stripe-Signature': `t=${t},v1=${refundSig}` })).status, 200);
    assert.equal((await fetch(`${base}/api/download/proposal?orderId=${encodeURIComponent(co.orderId)}&sig=${encodeURIComponent(downloadSig)}`)).status, 403);
  } finally {
    await new Promise((r) => server.close(r));
  }
});
