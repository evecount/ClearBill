// AI adapter tests. Stubbed HTTP only. No paid API is called.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createHmac } from 'node:crypto';
import * as core from '../src/core/index.mjs';
import { createApp } from '../src/server/app.mjs';
import { createMemoryStore } from '../src/server/store.mjs';
import { createStripeClient } from '../src/server/stripe.mjs';
import { rewriteWithAi, aiConfigured } from '../src/server/ai.mjs';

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

test('rewriteWithAi uses the stubbed response and never needs a real key', async () => {
  const calls = [];
  const draft = await rewriteWithAi({
    answers,
    ai: {
      apiUrl: 'https://ai.example.test/v1/chat/completions',
      apiKey: 'ai_fake_for_tests_only',
      model: 'stub-model',
      maxOutputTokens: 700,
      timeoutMs: 5000,
    },
    fetchImpl: async (url, init) => {
      calls.push({ url, init });
      return new Response(JSON.stringify({
        choices: [{ message: { content: JSON.stringify({
          summary: 'I will deliver a landing page and booking form for North Studio.',
          scope: ['Landing page', 'Booking form', 'Homepage copy rewrite'],
          timeline: [{ when: '3 weeks', note: 'Launch window named in the brief.' }],
        }) } }],
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    },
    log: { error() {} },
  });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://ai.example.test/v1/chat/completions');
  const body = JSON.parse(calls[0].init.body);
  assert.equal(body.max_tokens, 700);
  assert.equal(body.model, 'stub-model');
  assert.match(body.messages[1].content, /Never invent prices/);
  assert.equal(draft.scope.length, 3);
});

test('paid generation uses stubbed AI once, caches the proposal, and preview stays local', async () => {
  const clock = { t: 1_800_000_000_000 };
  const aiCalls = [];
  const stripeCalls = [];
  const fakeFetch = async (url, init) => {
    if (String(url).includes('ai.example.test')) {
      aiCalls.push(JSON.parse(init.body));
      return new Response(JSON.stringify({
        choices: [{ message: { content: JSON.stringify({
          summary: 'I will deliver a landing page, booking form, and homepage copy rewrite for North Studio.',
          scope: ['Landing page', 'Booking form', 'Homepage copy rewrite'],
          timeline: [
            { when: '3 weeks', note: 'Launch window named in the brief.' },
            { when: 'after 12 January', note: 'Start window named in the brief.' },
          ],
        }) } }],
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (String(url).includes('api.resend.com')) {
      return new Response(JSON.stringify({ id: 'email_fake' }), { status: 200 });
    }
    stripeCalls.push({ url, init });
    return new Response(JSON.stringify({ id: 'cs_fake_ai', url: 'https://checkout.stripe.test/ai' }),
      { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  const store = createMemoryStore();
  const handler = createApp({
    store, core, now: () => clock.t, fetchImpl: fakeFetch,
    log: { warn() {}, error() {} },
    config: {
      stripeSecretKey: 'sk_test_fake_only', stripeWebhookSecret: 'whsec_fake_ai_only',
      priceClearbill: 'price_fake_clearbill', publicBaseUrl: 'https://example.test',
      downloadLinkSecret: 'download_fake_ai_only', amountCents: 900,
      ai: {
        apiUrl: 'https://ai.example.test/v1/chat/completions',
        apiKey: 'ai_fake_for_tests_only',
        model: 'stub-model',
        maxOutputTokens: 700,
        timeoutMs: 5000,
        requireAi: true,
      },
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
    const preview = await (await post('/api/preview', { answers })).json();
    assert.equal(aiCalls.length, 0, 'preview must not call the AI adapter');
    assert.match(preview.preview.summary, /^I will deliver /);

    const co = await (await post('/api/checkout', { answers })).json();
    const order = await store.getOrder(co.orderId);
    const event = { id: 'evt_fake_ai_1', type: 'checkout.session.completed', data: { object: {
      id: order.checkoutSessionId, client_reference_id: order.id, metadata: { orderId: order.id },
      payment_status: 'paid', payment_intent: 'pi_fake_ai', amount_total: 900, currency: 'usd',
      customer_details: { email: 'buyer@example.test' },
    } } };
    const raw = JSON.stringify(event);
    const t = Math.floor(clock.t / 1000);
    const sig = createHmac('sha256', 'whsec_fake_ai_only').update(`${t}.${raw}`).digest('hex');
    assert.equal((await post('/api/stripe/webhook', raw, { 'Stripe-Signature': `t=${t},v1=${sig}` })).status, 200);
    assert.equal(aiCalls.length, 1);

    const paid = await (await fetch(base + '/api/proposal', { headers: { Authorization: `Bearer ${co.accessToken}` } })).json();
    assert.equal(paid.proposal.mode, 'ai');
    assert.equal(paid.proposal.investment.display, 'SGD 2500');
    assert.match(paid.proposal.summary, /North Studio/);
    assert.equal(aiCalls.length, 1, 'cached proposal must not bill a second AI call');
  } finally {
    await new Promise((r) => server.close(r));
  }
});

test('requireAi refuses paid generation when the adapter is unset', async () => {
  assert.equal(aiConfigured({ apiUrl: '', apiKey: '', model: '' }), false);
  const store = createMemoryStore();
  const handler = createApp({
    store, core, log: { warn() {}, error() {} },
    config: {
      stripeSecretKey: 'sk_test_fake_only', stripeWebhookSecret: 'whsec_fake_ai_only',
      priceClearbill: 'price_fake_clearbill', publicBaseUrl: 'https://example.test',
      amountCents: 900, requireAi: true,
    },
    stripe: { async createCheckoutSession() { return { id: 'cs_x', url: 'https://checkout.stripe.test/x' }; } },
  });
  const server = createServer(handler);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const co = await (await fetch(base + '/api/checkout', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ answers }),
    })).json();
    await store.updateOrder(co.orderId, { status: 'paid', paymentIntentId: 'pi_x' });
    const res = await fetch(base + '/api/proposal', { headers: { Authorization: `Bearer ${co.accessToken}` } });
    assert.equal(res.status, 500);
    const body = await res.json();
    assert.equal(body.retry, true);
  } finally {
    await new Promise((r) => server.close(r));
  }
});
