// Server/Stripe layer tests. Fake core, fake Stripe fetch, fake Resend,
// obviously fake credentials. No network beyond localhost, no real Stripe
// calls, no real email.
// Run: node --test test/server.test.mjs

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createHmac } from 'node:crypto';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createApp, sha256Hex } from '../src/server/app.mjs';
import { createMemoryStore, createFileStore, createTursoStore } from '../src/server/store.mjs';
import { createStripeClient } from '../src/server/stripe.mjs';
import { signDownloadToken } from '../src/server/email.mjs';

const WEBHOOK_SECRET = 'whsec_fake_for_tests_only';
const DOWNLOAD_SECRET = 'download_fake_for_tests_only';
const ANSWER_SENTINEL = 'SENTINEL_ANSWER_MUST_NOT_REACH_STRIPE';
const BUYER_EMAIL = 'buyer@example.test';

function makeFakeCore({ failTimes = 0 } = {}) {
  let failsLeft = failTimes;
  return {
    DISCLAIMER: 'ClearBill restates the brief. Fill every gap.',
    validateAnswers(input) {
      if (!input || typeof input !== 'object' || input.bad) return { ok: false, errors: ['bad answers'] };
      return { ok: true, answers: { brief: ANSWER_SENTINEL, price: 2500, note: ANSWER_SENTINEL } };
    },
    generatePreview: () => ({ title: 'Preview', scopePreview: ['one'], scopeCount: 3, timelineLocked: true }),
    generateProposal(answers) {
      if (failsLeft > 0) {
        failsLeft -= 1;
        throw new Error('forced generation failure');
      }
      return { title: 'Proposal', answers, scope: ['a', 'b'], investment: { display: 'USD 2500' } };
    },
    proposalToHtml: (proposal) => `<html><body>${proposal.title}</body></html>`,
  };
}

function decodeTursoArg(arg) {
  if (!arg || arg.type === 'null') return null;
  if (arg.type === 'integer' || arg.type === 'float') return Number(arg.value);
  return arg.value ?? null;
}

function encodeTursoValue(value) {
  if (value === null || value === undefined) return { type: 'null' };
  if (typeof value === 'number' && Number.isInteger(value)) return { type: 'integer', value: String(value) };
  if (typeof value === 'number') return { type: 'float', value };
  return { type: 'text', value: String(value) };
}

function fakeTursoFetch(db) {
  return async (_url, init) => {
    const body = JSON.parse(init.body);
    const results = [];
    for (const req of body.requests ?? []) {
      if (req.type === 'close') {
        results.push({ type: 'ok', response: { type: 'close' } });
        continue;
      }
      const sql = req.stmt?.sql ?? '';
      const args = (req.stmt?.args ?? []).map(decodeTursoArg);
      try {
        const stmt = db.prepare(sql);
        if (/^\s*select/i.test(sql)) {
          const rows = stmt.all(...args);
          const cols = rows[0] ? Object.keys(rows[0]).map((name) => ({ name })) : [];
          results.push({
            type: 'ok',
            response: {
              type: 'execute',
              result: {
                cols,
                rows: rows.map((row) => cols.map((c) => encodeTursoValue(row[c.name]))),
              },
            },
          });
        } else {
          stmt.run(...args);
          results.push({
            type: 'ok',
            response: { type: 'execute', result: { cols: [], rows: [] } },
          });
        }
      } catch (err) {
        results.push({ type: 'error', error: { message: err.message } });
      }
    }
    return new Response(JSON.stringify({ results }), {
      status: 200, headers: { 'Content-Type': 'application/json' },
    });
  };
}

async function startApp(overrides = {}) {
  const clock = { t: 1_800_000_000_000 };
  const stripeCalls = [];
  const resendCalls = [];
  let sessionN = 0;
  const fakeFetch = async (url, init) => {
    if (String(url).includes('api.resend.com')) {
      resendCalls.push({ url, init, body: JSON.parse(init.body) });
      if (overrides.resendStatus && overrides.resendStatus !== 200) {
        return new Response('nope', { status: overrides.resendStatus });
      }
      return new Response(JSON.stringify({ id: 'email_fake' }), {
        status: 200, headers: { 'Content-Type': 'application/json' },
      });
    }
    stripeCalls.push({ url, init });
    sessionN += 1;
    return new Response(JSON.stringify({
      id: `cs_test_fake_${sessionN}`,
      url: `https://checkout.stripe.test/session_${sessionN}`,
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  const store = overrides.store ?? createMemoryStore();
  const config = {
    stripeSecretKey: 'sk_test_fake_for_tests_only',
    stripeWebhookSecret: WEBHOOK_SECRET,
    priceClearbill: 'price_fake_clearbill',
    publicBaseUrl: 'https://clearbill.example.test',
    downloadLinkSecret: DOWNLOAD_SECRET,
    resendApiKey: 're_fake_for_tests_only',
    emailFrom: 'ClearBill <noreply@example.test>',
    amountCents: 900,
    currency: 'usd',
    rateLimits: {
      preview: { limit: 1000, windowMs: 600_000 },
      checkout: { limit: 1000, windowMs: 600_000 },
      download: { limit: 1000, windowMs: 600_000 },
    },
    ...overrides.config,
  };
  const handler = createApp({
    store,
    core: overrides.core ?? makeFakeCore(),
    config,
    now: () => clock.t,
    fetchImpl: fakeFetch,
    stripe: createStripeClient({ secretKey: config.stripeSecretKey, fetchImpl: fakeFetch }),
    log: { warn() {}, error() {} },
  });
  const server = createServer(handler);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  return { base, store, clock, stripeCalls, resendCalls, close: () => new Promise((r) => server.close(r)) };
}

const post = (base, path, body, headers = {}) => fetch(base + path, {
  method: 'POST', headers: { 'Content-Type': 'application/json', ...headers },
  body: typeof body === 'string' ? body : JSON.stringify(body),
});
const get = (base, path, token) => fetch(base + path, {
  headers: token ? { Authorization: `Bearer ${token}` } : {},
});
async function checkout(app, answers = {}) {
  const res = await post(app.base, '/api/checkout', { answers });
  return { res, body: await res.json() };
}
function signedWebhook(app, event, { secret = WEBHOOK_SECRET, atMs = app.clock.t } = {}) {
  const raw = JSON.stringify(event);
  const t = Math.floor(atMs / 1000);
  const sig = createHmac('sha256', secret).update(`${t}.${raw}`).digest('hex');
  return post(app.base, '/api/stripe/webhook', raw, { 'Stripe-Signature': `t=${t},v1=${sig}` });
}
let eventN = 0;
const completedEvent = (order, extra = {}) => ({
  id: `evt_fake_${++eventN}`,
  type: 'checkout.session.completed',
  data: { object: {
    id: order.checkoutSessionId, client_reference_id: order.id, metadata: { orderId: order.id },
    payment_status: 'paid', payment_intent: `pi_fake_${order.id}`,
    amount_total: order.amountCents, currency: 'usd',
    customer_details: { email: BUYER_EMAIL }, ...extra,
  } },
});
function downloadQuery(orderId, secret = DOWNLOAD_SECRET) {
  return `orderId=${encodeURIComponent(orderId)}&sig=${encodeURIComponent(signDownloadToken(orderId, secret))}`;
}

test('health and preview work without Stripe env; checkout fails clearly', async () => {
  const app = await startApp({ config: { stripeSecretKey: '', stripeWebhookSecret: '', priceClearbill: '', publicBaseUrl: '' } });
  try {
    assert.equal((await get(app.base, '/api/health')).status, 200);
    const preview = await post(app.base, '/api/preview', { answers: {} });
    assert.equal(preview.status, 200);
    const p = await preview.json();
    assert.ok(p.preview.scopePreview);
    const { res, body } = await checkout(app);
    assert.equal(res.status, 503);
    assert.equal(body.error, 'stripe_not_configured');
    assert.match(body.message, /Nothing has been charged/);
    assert.ok(body.missing.includes('STRIPE_SECRET_KEY'));
    assert.equal(app.stripeCalls.length, 0);
  } finally { await app.close(); }
});

test('checkout: one-time US$9 session, orderId-only metadata, answers never sent, token hashed', async () => {
  const app = await startApp();
  try {
    const { res, body } = await checkout(app);
    assert.equal(res.status, 200);
    assert.equal(body.amountUsd, 9);
    assert.equal(body.amountCents, 900);
    assert.ok(body.checkoutUrl.startsWith('https://checkout.stripe.test/'));
    assert.ok(body.accessToken.length >= 40);

    assert.equal(app.stripeCalls.length, 1);
    const { init } = app.stripeCalls[0];
    assert.ok(!init.body.includes(ANSWER_SENTINEL), 'answers leaked to Stripe');
    assert.ok(!init.body.includes(body.accessToken), 'access token leaked to Stripe');
    assert.ok(!init.body.includes(BUYER_EMAIL), 'email leaked to Stripe metadata path');
    const form = new URLSearchParams(init.body);
    assert.equal(form.get('mode'), 'payment');
    assert.equal(form.get('line_items[0][price]'), 'price_fake_clearbill');
    assert.equal(form.get('line_items[0][quantity]'), '1');
    assert.equal(form.get('allow_promotion_codes'), 'false');
    assert.equal(form.get('client_reference_id'), body.orderId);
    assert.equal(form.get('metadata[orderId]'), body.orderId);
    assert.deepEqual([...form.keys()].filter((k) => k.startsWith('metadata[')), ['metadata[orderId]']);
    assert.equal(form.get('payment_intent_data[metadata][orderId]'), body.orderId);
    assert.equal(form.get('payment_method_types[0]'), null);
    assert.ok(form.get('success_url').includes(body.orderId));
    assert.ok(!form.get('success_url').includes(body.accessToken));
    assert.equal(init.headers['Idempotency-Key'], `clearbill-checkout-${body.orderId}`);

    const order = await app.store.getOrder(body.orderId);
    assert.equal(order.accessTokenHash, sha256Hex(body.accessToken));
    assert.ok(!JSON.stringify(order).includes(body.accessToken), 'raw token stored');
    assert.equal(order.answers.note, ANSWER_SENTINEL);
  } finally { await app.close(); }
});

test('webhook signature: valid accepted, invalid and stale rejected', async () => {
  const app = await startApp();
  try {
    const { body } = await checkout(app);
    const order = await app.store.getOrder(body.orderId);
    assert.equal((await signedWebhook(app, completedEvent(order), { secret: 'whsec_fake_wrong' })).status, 400);
    assert.equal((await signedWebhook(app, completedEvent(order), { atMs: app.clock.t - 10 * 60 * 1000 })).status, 400);
    assert.equal((await post(app.base, '/api/stripe/webhook', JSON.stringify(completedEvent(order)), { 'Stripe-Signature': 't=1,v1=zz' })).status, 400);
    assert.equal((await app.store.getOrder(body.orderId)).status, 'pending');
    assert.equal((await signedWebhook(app, completedEvent(order))).status, 200);
    assert.equal((await app.store.getOrder(body.orderId)).status, 'paid');
    assert.equal((await signedWebhook(app, { id: `evt_fake_${++eventN}`, type: 'customer.created', data: { object: {} } })).status, 200);
  } finally { await app.close(); }
});

test('duplicate webhook event is a no-op; unpaid session grants nothing', async () => {
  const app = await startApp();
  try {
    const { body } = await checkout(app);
    const order = await app.store.getOrder(body.orderId);
    await signedWebhook(app, completedEvent(order, { payment_status: 'unpaid' }));
    assert.equal((await app.store.getOrder(body.orderId)).status, 'pending');
    assert.equal(app.resendCalls.length, 0);

    const event = completedEvent(order);
    assert.equal((await signedWebhook(app, event)).status, 200);
    const paidAt = (await app.store.getOrder(body.orderId)).paidAt;
    app.clock.t += 60_000;
    assert.equal((await signedWebhook(app, event)).status, 200);
    assert.equal((await app.store.getOrder(body.orderId)).paidAt, paidAt);
    assert.equal(app.resendCalls.length, 1);
  } finally { await app.close(); }
});

test('amount or currency mismatch grants nothing and sends no email', async () => {
  const app = await startApp();
  try {
    const a = (await checkout(app)).body;
    await signedWebhook(app, completedEvent(await app.store.getOrder(a.orderId), { amount_total: 1900 }));
    assert.equal((await app.store.getOrder(a.orderId)).status, 'pending');

    const b = (await checkout(app)).body;
    await signedWebhook(app, completedEvent(await app.store.getOrder(b.orderId), { currency: 'eur' }));
    assert.equal((await app.store.getOrder(b.orderId)).status, 'pending');
    assert.equal((await get(app.base, '/api/proposal', a.accessToken)).status, 402);
    assert.equal(app.resendCalls.length, 0);
  } finally { await app.close(); }
});

test('token inactive before payment, active after, revoked on full refund', async () => {
  const app = await startApp();
  try {
    const { body } = await checkout(app);
    assert.equal((await get(app.base, '/api/proposal', body.accessToken)).status, 402);
    assert.equal((await get(app.base, '/api/proposal')).status, 401);
    assert.equal((await get(app.base, '/api/proposal', 'not-a-real-token')).status, 401);
    let status = await (await get(app.base, `/api/order-status?orderId=${body.orderId}`, body.accessToken)).json();
    assert.equal(status.status, 'pending');
    assert.equal((await get(app.base, `/api/order-status?orderId=${body.orderId}`, 'nope')).status, 404);

    const order = await app.store.getOrder(body.orderId);
    await signedWebhook(app, completedEvent(order));
    status = await (await get(app.base, `/api/order-status?orderId=${body.orderId}`, body.accessToken)).json();
    assert.equal(status.status, 'paid');
    const planRes = await get(app.base, '/api/proposal', body.accessToken);
    assert.equal(planRes.status, 200);
    assert.equal((await planRes.json()).proposal.scope.length, 2);

    await signedWebhook(app, {
      id: `evt_fake_${++eventN}`, type: 'charge.refunded',
      data: { object: { payment_intent: `pi_fake_${body.orderId}`, refunded: false, amount: 900, amount_refunded: 100 } },
    });
    assert.equal((await get(app.base, '/api/proposal', body.accessToken)).status, 200, 'partial refund must not revoke');

    await signedWebhook(app, {
      id: `evt_fake_${++eventN}`, type: 'charge.refunded',
      data: { object: { payment_intent: `pi_fake_${body.orderId}`, refunded: true, amount: 900, amount_refunded: 900 } },
    });
    assert.equal((await get(app.base, '/api/proposal', body.accessToken)).status, 403);
    assert.equal((await get(app.base, '/api/proposal.html', body.accessToken)).status, 403);
    assert.equal((await get(app.base, `/api/download?${downloadQuery(body.orderId)}`)).status, 403);
    assert.equal((await get(app.base, `/api/download/proposal?${downloadQuery(body.orderId)}`)).status, 403);
  } finally { await app.close(); }
});

test('HTML download requires a paid token and serves an attachment', async () => {
  const app = await startApp();
  try {
    const { body } = await checkout(app);
    assert.equal((await get(app.base, '/api/proposal.html', body.accessToken)).status, 402);
    await signedWebhook(app, completedEvent(await app.store.getOrder(body.orderId)));
    const res = await get(app.base, '/api/proposal.html', body.accessToken);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type'), /text\/html/);
    assert.match(res.headers.get('content-disposition'), /attachment; filename="clearbill-proposal.html"/);
    assert.match(await res.text(), /Proposal/);
  } finally { await app.close(); }
});

test('paid webhook emails an HMAC-signed download link; bad sig and refund fail closed', async () => {
  const app = await startApp();
  try {
    const { body } = await checkout(app);
    assert.equal((await get(app.base, `/api/download?${downloadQuery(body.orderId)}`)).status, 402);
    await signedWebhook(app, completedEvent(await app.store.getOrder(body.orderId)));

    assert.equal(app.resendCalls.length, 1);
    const mail = app.resendCalls[0].body;
    assert.deepEqual(mail.to, [BUYER_EMAIL]);
    assert.equal(mail.from, 'ClearBill <noreply@example.test>');
    assert.match(mail.text, /orderId=/);
    assert.match(mail.text, /sig=/);
    assert.ok(!mail.text.includes(body.accessToken), 'access token must not travel in email');
    assert.ok(!mail.text.includes(ANSWER_SENTINEL), 'answers must not travel in email');
    const stored = await app.store.getOrder(body.orderId);
    assert.equal(stored.email, BUYER_EMAIL);
    assert.ok(stored.emailSentAt);

    const proposal = await get(app.base, `/api/download/proposal?${downloadQuery(body.orderId)}`);
    assert.equal(proposal.status, 200);
    assert.equal((await proposal.json()).proposal.scope.length, 2);
    const html = await get(app.base, `/api/download?${downloadQuery(body.orderId)}`);
    assert.equal(html.status, 200);
    assert.match(await html.text(), /Proposal/);

    assert.equal((await get(app.base, `/api/download/proposal?orderId=${body.orderId}&sig=not-a-real-sig`)).status, 403);
    assert.equal((await get(app.base, `/api/download/proposal?${downloadQuery(body.orderId, 'wrong-secret')}`)).status, 403);
  } finally { await app.close(); }
});

test('session expiry releases the order; payment failure is recorded, retry still possible', async () => {
  const app = await startApp();
  try {
    const first = (await checkout(app)).body;
    await signedWebhook(app, {
      id: `evt_fake_${++eventN}`, type: 'payment_intent.payment_failed',
      data: { object: { id: 'pi_fake_x', metadata: { orderId: first.orderId }, last_payment_error: { code: 'card_declined', message: 'Declined.' } } },
    });
    let order = await app.store.getOrder(first.orderId);
    assert.equal(order.status, 'pending');
    assert.equal(order.lastPaymentFailure.code, 'card_declined');

    await signedWebhook(app, {
      id: `evt_fake_${++eventN}`, type: 'checkout.session.expired',
      data: { object: { client_reference_id: first.orderId, metadata: { orderId: first.orderId } } },
    });
    order = await app.store.getOrder(first.orderId);
    assert.equal(order.status, 'expired');
  } finally { await app.close(); }
});

test('async payment success grants after an unpaid completed session', async () => {
  const app = await startApp();
  try {
    const { body } = await checkout(app);
    const order = await app.store.getOrder(body.orderId);
    await signedWebhook(app, completedEvent(order, { payment_status: 'unpaid' }));
    assert.equal((await app.store.getOrder(body.orderId)).status, 'pending');
    await signedWebhook(app, {
      id: `evt_fake_${++eventN}`,
      type: 'checkout.session.async_payment_succeeded',
      data: { object: {
        id: order.checkoutSessionId, client_reference_id: order.id, metadata: { orderId: order.id },
        payment_status: 'paid', payment_intent: `pi_fake_${order.id}`,
        amount_total: 900, currency: 'usd', customer_details: { email: BUYER_EMAIL },
      } },
    });
    assert.equal((await app.store.getOrder(body.orderId)).status, 'paid');
    assert.equal((await get(app.base, '/api/proposal', body.accessToken)).status, 200);
  } finally { await app.close(); }
});

test('generation failure after payment can be retried without paying again', async () => {
  const app = await startApp({ core: makeFakeCore({ failTimes: 2 }) });
  try {
    const { body } = await checkout(app);
    await signedWebhook(app, completedEvent(await app.store.getOrder(body.orderId)));
    const failed = await get(app.base, '/api/proposal', body.accessToken);
    assert.equal(failed.status, 500);
    const err = await failed.json();
    assert.equal(err.error, 'generation_failed');
    assert.equal(err.retry, true);
    assert.equal((await app.store.getOrder(body.orderId)).status, 'paid');

    const retry = await post(app.base, '/api/proposal/retry', {}, { Authorization: `Bearer ${body.accessToken}` });
    assert.equal(retry.status, 200);
    assert.equal((await retry.json()).proposal.title, 'Proposal');
    assert.equal(app.stripeCalls.length, 1);
  } finally { await app.close(); }
});

test('rate limits, body cap and JSON errors', async () => {
  const app = await startApp({ config: { rateLimits: { preview: { limit: 2, windowMs: 600_000 }, checkout: { limit: 1, windowMs: 600_000 } } } });
  try {
    assert.equal((await post(app.base, '/api/preview', { answers: {} })).status, 200);
    assert.equal((await post(app.base, '/api/preview', { answers: {} })).status, 200);
    assert.equal((await post(app.base, '/api/preview', { answers: {} })).status, 429);
    assert.equal((await checkout(app)).res.status, 200);
    assert.equal((await checkout(app)).res.status, 429);
  } finally { await app.close(); }

  const app2 = await startApp();
  try {
    assert.equal((await post(app2.base, '/api/preview', '{not json')).status, 400);
    assert.equal((await post(app2.base, '/api/preview', { answers: { bad: true } })).status, 400);
    assert.equal((await post(app2.base, '/api/preview', { answers: {}, pad: 'x'.repeat(40_000) })).status, 413);
  } finally { await app2.close(); }
});

test('static serving with traversal and dotfile protection', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'clearbill-public-'));
  writeFileSync(join(dir, 'index.html'), '<h1>ClearBill</h1>');
  writeFileSync(join(dir, '.env'), 'SHOULD_NOT_BE_SERVED');
  const app = await startApp({ config: { publicDir: dir } });
  try {
    const home = await get(app.base, '/');
    assert.equal(home.status, 200);
    assert.match(await home.text(), /ClearBill/);
    assert.equal(home.headers.get('access-control-allow-origin'), null);
    assert.equal((await get(app.base, '/success.html?orderId=ord_x')).status, 200);
    for (const path of ['/.env', '/..%2f..%2fetc%2fpasswd', '/%2e%2e/%2e%2e/etc/passwd', '/missing.html']) {
      assert.equal((await get(app.base, path)).status, 404, path);
    }
  } finally { await app.close(); }
});

test('JSON file store persists orders and processed events across reload', async () => {
  const file = join(mkdtempSync(join(tmpdir(), 'clearbill-data-')), 'orders.json');
  const app = await startApp({ store: createFileStore(file) });
  let orderId;
  try {
    const { body } = await checkout(app);
    orderId = body.orderId;
    await signedWebhook(app, completedEvent(await app.store.getOrder(orderId)));
  } finally { await app.close(); }
  const reloaded = createFileStore(file);
  assert.equal((await reloaded.getOrder(orderId)).status, 'paid');
  assert.equal(await reloaded.hasProcessedEvent(`evt_fake_${eventN}`), true);
});

test('Turso HTTP store persists orders, email and processed events', async () => {
  const db = new DatabaseSync(':memory:');
  const store = createTursoStore({
    url: 'libsql://clearbill-test.turso.test',
    authToken: 'turso_fake_for_tests_only',
    fetchImpl: fakeTursoFetch(db),
  });
  await store.init();
  const app = await startApp({ store });
  try {
    const { body } = await checkout(app);
    await signedWebhook(app, completedEvent(await store.getOrder(body.orderId)));
    const order = await store.getOrder(body.orderId);
    assert.equal(order.status, 'paid');
    assert.equal(order.email, BUYER_EMAIL);
    assert.equal(order.amountCents, 900);
    assert.equal(await store.hasProcessedEvent(`evt_fake_${eventN}`), true);
    assert.equal((await get(app.base, '/api/proposal', body.accessToken)).status, 200);
  } finally {
    await app.close();
    db.close();
  }
});
