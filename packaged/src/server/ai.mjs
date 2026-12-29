// One small server-side AI adapter. Configured only by environment variables.
// Tests inject fetchImpl and never call a paid API.
//
// Caps:
//   input: brief already capped at 4000 characters by validateAnswers
//   output: AI_MAX_OUTPUT_TOKENS (default 700)
//   timeout: AI_TIMEOUT_MS (default 15000)
// Preview never calls this adapter, so unpaid visitors cannot run up model cost.

export const AI_DEFAULTS = Object.freeze({
  maxOutputTokens: 700,
  timeoutMs: 15_000,
});

export function aiConfigFromEnv(env = process.env) {
  const maxOut = Number(env.AI_MAX_OUTPUT_TOKENS);
  const timeout = Number(env.AI_TIMEOUT_MS);
  return {
    apiUrl: env.AI_API_URL || "",
    apiKey: env.AI_API_KEY || "",
    model: env.AI_MODEL || "",
    maxOutputTokens: Number.isInteger(maxOut) && maxOut > 0 ? Math.min(maxOut, 1200) : AI_DEFAULTS.maxOutputTokens,
    timeoutMs: Number.isInteger(timeout) && timeout > 0 ? Math.min(timeout, 30_000) : AI_DEFAULTS.timeoutMs,
    requireAi: env.CLEARBILL_REQUIRE_AI === "1",
  };
}

export function missingAiEnv(ai) {
  const missing = [];
  if (!ai?.apiUrl) missing.push("AI_API_URL");
  if (!ai?.apiKey) missing.push("AI_API_KEY");
  if (!ai?.model) missing.push("AI_MODEL");
  return missing;
}

export function aiConfigured(ai) {
  return missingAiEnv(ai).length === 0;
}

function extractJson(text) {
  const raw = String(text || "").trim();
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const body = fenced ? fenced[1] : raw;
  const start = body.indexOf("{");
  const end = body.lastIndexOf("}");
  if (start === -1 || end === -1) throw new Error("AI response was not JSON.");
  return JSON.parse(body.slice(start, end + 1));
}

export function buildRewritePrompt(answers) {
  return [
    "You write a short freelance proposal in the freelancer's voice.",
    "Return JSON only with keys: summary (string), scope (array of deliverable strings), timeline (array of {when, note}).",
    "Rules:",
    "- Write as the freelancer: I will deliver...",
    "- Do not paste the client's brief verbatim.",
    "- Deduplicate scope and phrase each item as a deliverable.",
    "- Use only dates or durations that appear in the brief. If none, leave timeline empty.",
    "- Never invent prices, rates, tiers, credentials, contracts, or legal terms.",
    "- Never mention any price. The server inserts the freelancer's price later.",
    `Client name: ${answers.clientName || "[Client name]"}`,
    `Freelancer name: ${answers.freelancerName || "[Your name]"}`,
    `Business: ${answers.businessName || "[Your business name]"}`,
    "Brief:",
    answers.brief,
  ].join("\n");
}

export async function rewriteWithAi({
  answers, ai, fetchImpl = globalThis.fetch, log = console,
} = {}) {
  if (!aiConfigured(ai)) {
    const err = new Error("AI adapter is not configured.");
    err.code = "AI_NOT_CONFIGURED";
    throw err;
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ai.timeoutMs);
  try {
    const res = await fetchImpl(ai.apiUrl, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${ai.apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: ai.model,
        temperature: 0.2,
        max_tokens: ai.maxOutputTokens,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: "Return a JSON proposal draft. Follow the user rules exactly." },
          { role: "user", content: buildRewritePrompt(answers) },
        ],
      }),
      signal: controller.signal,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(data?.error?.message || `AI request failed (${res.status})`);
      err.code = "AI_REQUEST_FAILED";
      throw err;
    }
    const text = data?.choices?.[0]?.message?.content || data?.output_text || "";
    return extractJson(text);
  } catch (err) {
    log.error?.(`AI rewrite failed: ${err?.message || err}`);
    throw err;
  } finally {
    clearTimeout(timer);
  }
}
