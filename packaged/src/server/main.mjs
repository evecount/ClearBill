// Entry point: node src/server/main.mjs
// Health, preview and static files work with no Stripe env at all; checkout
// fails clearly (503, naming the missing vars) until Stripe is configured.
// Turso is used when TURSO_DATABASE_URL and TURSO_AUTH_TOKEN are set;
// otherwise DATA_FILE or in-memory.

import { createServer } from 'node:http';
import * as core from '../core/index.mjs';
import { createApp } from './app.mjs';
import { configFromEnv, missingStripeEnv } from './config.mjs';
import { missingEmailEnv } from './email.mjs';
import { aiConfigFromEnv, missingAiEnv } from './ai.mjs';
import { createStoreFromEnv } from './store.mjs';

const config = configFromEnv();
const store = await createStoreFromEnv(process.env);
if (config.tursoDatabaseUrl && config.tursoAuthToken) {
  console.log('Using Turso HTTP store for orders and webhook events.');
} else if (!config.dataFile) {
  console.warn('DATA_FILE is not set: orders live in memory and vanish on restart.');
}
const missing = missingStripeEnv(config);
if (missing.length) console.warn(`Stripe not configured yet (missing: ${missing.join(', ')}). Checkout will return 503.`);
const missingMail = missingEmailEnv(config);
if (missingMail.length) {
  console.warn(`Download email not configured yet (missing: ${missingMail.join(', ')}). Payment can still unlock the in-browser proposal.`);
}
const ai = aiConfigFromEnv();
const missingAi = missingAiEnv(ai);
if (missingAi.length) {
  console.warn(`AI adapter not configured (missing: ${missingAi.join(', ')}). Preview uses the deterministic rewrite. Paid generation uses that rewrite unless CLEARBILL_REQUIRE_AI=1.`);
}

const server = createServer(createApp({ store, core, config }));
server.listen(config.port, () => console.log(`ClearBill packaged listening on port ${config.port}`));
