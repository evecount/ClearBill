// Proposal builder. Zero dependencies, no I/O.
//
// The deterministic path rewrites a messy brief into the freelancer's
// voice. It does not paste the client's sentences back as the proposal.
//
// Guardrails:
//  - The only price in the proposal is the figure the freelancer entered.
//  - No tiers, rates, credentials, contracts, or legal terms are invented.
//  - Dates and durations appear only when they were found in the brief.
//  - Missing names, currency, credentials and contact details stay as gaps.

export const PROPOSAL_VERSION = 2;

export const GAP = Object.freeze({
  freelancerName: "[Your name]",
  businessName: "[Your business name]",
  clientName: "[Client name]",
  currency: "[Currency]",
  startDate: "[Start date]",
  deliveryDate: "[Delivery date]",
  credentials: "[Your credentials]",
  contact: "[Contact details]",
  paymentTerms: "[Payment terms you choose]",
  scope: "[Scope: list the deliverables you will provide]",
});

export const DISCLAIMER =
  "ClearBill writes a proposal from the brief you pasted. It does not add prices, rates, tiers, credentials, contracts, or legal terms. Fill every gap before you send this.";

const MAX_SCOPE = 8;
const MAX_TIMELINE = 6;
const MAX_ITEM = 180;

const TIME_RE =
  /\b(\d+\s*(?:day|days|week|weeks|month|months)|(?:by|before|after|from|until)\s+[A-Za-z0-9 ,/-]{3,40}|(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+\d{1,2}(?:,?\s*\d{4})?|\d{1,2}\s+(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)|\d{4}-\d{2}-\d{2}|q[1-4]\s*\d{0,4})\b/gi;

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function clip(text, max = MAX_ITEM) {
  const s = String(text || "").replace(/\s+/g, " ").trim();
  if (s.length <= max) return s;
  return `${s.slice(0, max - 1).trim()}...`;
}

function sentences(brief) {
  return String(brief)
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.replace(/^[-*•\d.)\s]+/, "").trim())
    .filter((s) => s.length >= 8);
}

function bulletLines(brief) {
  return String(brief)
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => /^([-*•]|\d+[.)])\s+\S/.test(line))
    .map((line) => line.replace(/^([-*•]|\d+[.)])\s+/, "").trim())
    .filter(Boolean);
}

function uniqueKeepOrder(items) {
  const seen = new Set();
  const out = [];
  for (const item of items) {
    const key = String(item).toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return out;
}

export function extractTimePhrases(brief) {
  const found = [];
  const re = new RegExp(TIME_RE.source, "gi");
  let match;
  while ((match = re.exec(String(brief))) && found.length < MAX_TIMELINE) {
    found.push(clip(match[0], 80));
  }
  return uniqueKeepOrder(found);
}

function isTimelineOnly(text) {
  const s = String(text || "").trim();
  if (!s) return true;
  if (/^(please\s+)?(start|launch|deliver|due|finish|complete)\b/i.test(s) && extractTimePhrases(s).length) {
    return true;
  }
  if (/^(by|before|after|from|until)\b/i.test(s) && extractTimePhrases(s).length) return true;
  return false;
}

function splitCompound(text) {
  const s = String(text || "").trim();
  const m = s.match(/^(?:need|want|looking for)\s+(?:a|an|the)?\s*(.+?)\s+and\s+(?:a|an|the)?\s*(.+)$/i);
  if (m) return [m[1].trim(), m[2].trim()];
  return [s];
}

function titleCase(text) {
  const s = clip(text, MAX_ITEM);
  if (!s) return s;
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export function asDeliverable(raw) {
  let s = String(raw || "").replace(/\s+/g, " ").trim().replace(/[.!?]+$/, "");
  s = s.replace(/^(please|kindly)\s+/i, "");
  s = s.replace(/^(i need|we need|need|want|looking for)\s+/i, "");
  s = s.replace(/^(a|an|the)\s+/i, "");
  const rewrite = s.match(/^rewrite\s+(?:the\s+)?(.+)$/i);
  if (rewrite) return titleCase(`${rewrite[1].replace(/[.!?]+$/, "")} rewrite`);
  const add = s.match(/^(?:add|include|create|build|make)\s+(?:a|an|the)?\s*(.+)$/i);
  if (add) return titleCase(add[1].replace(/[.!?]+$/, ""));
  s = s.replace(/^(a|an|the)\s+/i, "");
  s = s.replace(/^simple\s+/i, "");
  return titleCase(s);
}

function dedupeKey(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\b(a|an|the|for|simple|please|need|add|studio)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function similarKey(a, b) {
  if (!a || !b) return false;
  if (a === b) return true;
  if (a.includes(b) || b.includes(a)) return true;
  return false;
}

function extractScope(brief) {
  const source = sentences(brief);
  const raw = [];
  for (const item of source) {
    if (isTimelineOnly(item)) continue;
    for (const part of splitCompound(item)) {
      if (!isTimelineOnly(part)) raw.push(part);
    }
  }
  const deliverables = [];
  const keys = [];
  for (const item of raw) {
    const phrased = asDeliverable(item);
    const key = dedupeKey(phrased);
    if (!key) continue;
    if (keys.some((existing) => similarKey(existing, key))) continue;
    keys.push(key);
    deliverables.push(phrased);
    if (deliverables.length >= MAX_SCOPE) break;
  }
  if (!deliverables.length) return [GAP.scope];
  return deliverables;
}

function extractTimeline(brief) {
  const items = extractTimePhrases(brief).map((when) => ({
    when,
    note: "Named in the brief. Confirm this date or duration before you send.",
  }));
  items.push({ when: GAP.startDate, note: "Fill in the start date you agree with the client." });
  items.push({ when: GAP.deliveryDate, note: "Fill in the delivery date you agree with the client." });
  return items;
}

function formatPrice(answers) {
  const currency = answers.currency || GAP.currency;
  const amount = Number(answers.price);
  const shown = Number.isInteger(amount) ? String(amount) : amount.toFixed(2);
  return `${currency} ${shown}`;
}

function names(answers) {
  return {
    freelancerName: answers.freelancerName || GAP.freelancerName,
    businessName: answers.businessName || GAP.businessName,
    clientName: answers.clientName || GAP.clientName,
  };
}

function joinList(items) {
  if (items.length === 1) return items[0];
  if (items.length === 2) return `${items[0]} and ${items[1]}`;
  return `${items.slice(0, -1).join(", ")}, and ${items[items.length - 1]}`;
}

function summaryFrom(answers, scope, times) {
  const who = names(answers);
  const work = scope.filter((item) => item !== GAP.scope).map((item) => item.charAt(0).toLowerCase() + item.slice(1));
  const lead = work.length
    ? `I will deliver ${joinList(work.slice(0, 4))} for ${who.clientName}.`
    : `I will confirm the deliverables with ${who.clientName} before work starts.`;
  const timing = times.length
    ? ` The brief names ${joinList(times)}.`
    : " The brief does not name a start or delivery date, so those stay as gaps.";
  return `${lead}${timing} I have not added a price beyond the figure below, and I have left credentials and contact details for you to fill.`;
}

function gapsFor(answers) {
  const gaps = [];
  if (!answers.freelancerName) gaps.push(GAP.freelancerName);
  if (!answers.businessName) gaps.push(GAP.businessName);
  if (!answers.clientName) gaps.push(GAP.clientName);
  if (!answers.currency) gaps.push(GAP.currency);
  gaps.push(GAP.credentials, GAP.contact, GAP.startDate, GAP.deliveryDate, GAP.paymentTerms);
  return gaps;
}

function baseProposal(answers, { summary, scope, timeline, mode }) {
  const who = names(answers);
  return {
    version: PROPOSAL_VERSION,
    mode,
    title: `Proposal for ${who.clientName}`,
    preparedFor: who.clientName,
    preparedBy: who.freelancerName,
    businessName: who.businessName,
    summary,
    scope,
    timeline,
    investment: {
      label: "Your price",
      amount: answers.price,
      currency: answers.currency,
      display: formatPrice(answers),
      note: "This is the price you entered. ClearBill did not add a rate, a tier, or a second figure.",
    },
    gaps: gapsFor(answers),
    fillIn: [
      { field: "credentials", value: GAP.credentials },
      { field: "contact", value: GAP.contact },
      { field: "paymentTerms", value: GAP.paymentTerms },
    ],
    disclaimer: DISCLAIMER,
  };
}

export function generateProposal(answers) {
  const scope = extractScope(answers.brief);
  const times = extractTimePhrases(answers.brief);
  const proposal = baseProposal(answers, {
    summary: summaryFrom(answers, scope, times),
    scope,
    timeline: extractTimeline(answers.brief),
    mode: "rewrite",
  });
  assertSellable(proposal, answers);
  return proposal;
}

export function generatePreview(answers) {
  const full = generateProposal(answers);
  return {
    version: full.version,
    mode: full.mode,
    title: full.title,
    preparedFor: full.preparedFor,
    preparedBy: full.preparedBy,
    summary: full.summary,
    scopePreview: full.scope.slice(0, 1),
    scopeCount: full.scope.length,
    timelineLocked: true,
    investmentDisplay: full.investment.display,
    remainingNote: "The full scope, timeline, and downloadable proposal unlock after payment.",
    gaps: full.gaps,
    disclaimer: full.disclaimer,
  };
}

function normalizeText(value) {
  return String(value || "").toLowerCase().replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
}

export function isVerbatimEcho(proposal, answers) {
  const brief = normalizeText(answers.brief);
  const summary = normalizeText(proposal?.summary);
  if (!summary) return true;
  if (summary === brief) return true;
  if (brief.includes(summary) && summary.length > 40) return true;
  const firstSentence = normalizeText(sentences(answers.brief)[0] || "");
  if (firstSentence && summary.startsWith(firstSentence)) return true;
  const scope = Array.isArray(proposal?.scope) ? proposal.scope : [];
  if (scope.some((item) => normalizeText(item) === firstSentence && firstSentence.length > 20)) return true;
  return false;
}

const INVENTED_LEGAL = /\b(indemnif|governing law|this agreement|hereinafter|witnesseth)\b/i;
const INVENTED_CREDENTIAL = /\b(award[- ]winning|certified|years of experience|as seen in)\b/i;

export function assertSellable(proposal, answers) {
  if (!proposal || typeof proposal !== "object") {
    const err = new Error("Proposal generation produced no document.");
    err.code = "UNSELLABLE";
    throw err;
  }
  if (isVerbatimEcho(proposal, answers)) {
    const err = new Error("Proposal generation echoed the brief instead of writing a proposal.");
    err.code = "UNSELLABLE";
    throw err;
  }
  if (proposal.investment?.amount !== answers.price) {
    const err = new Error("Proposal price must be the figure the freelancer entered.");
    err.code = "UNSELLABLE";
    throw err;
  }
  const blob = JSON.stringify(proposal);
  if (INVENTED_LEGAL.test(blob) || INVENTED_CREDENTIAL.test(blob)) {
    const err = new Error("Proposal generation added credentials or legal terms.");
    err.code = "UNSELLABLE";
    throw err;
  }
  const allowedTimes = extractTimePhrases(answers.brief).map(normalizeText);
  for (const row of proposal.timeline || []) {
    const when = String(row?.when || "");
    if (when.startsWith("[")) continue;
    const found = allowedTimes.some((t) => normalizeText(when).includes(t) || t.includes(normalizeText(when)));
    if (!found && extractTimePhrases(when).length) {
      const err = new Error("Proposal generation invented a date or duration.");
      err.code = "UNSELLABLE";
      throw err;
    }
  }
  return proposal;
}

export function applyModelDraft(answers, draft) {
  const times = extractTimePhrases(answers.brief);
  const scope = uniqueKeepOrder((draft.scope || []).map((item) => clip(item)).filter(Boolean)).slice(0, MAX_SCOPE);
  const timeline = [];
  for (const row of draft.timeline || []) {
    const when = clip(row?.when || row, 80);
    if (!when) continue;
    if (when.startsWith("[")) {
      timeline.push({ when, note: clip(row?.note || "Fill this gap before you send.", 180) });
      continue;
    }
    const allowed = times.some((t) => normalizeText(when).includes(normalizeText(t)) || normalizeText(t).includes(normalizeText(when)));
    if (allowed) {
      timeline.push({
        when,
        note: clip(row?.note || "Named in the brief. Confirm this date or duration before you send.", 180),
      });
    }
  }
  if (!timeline.some((row) => row.when === GAP.startDate)) {
    timeline.push({ when: GAP.startDate, note: "Fill in the start date you agree with the client." });
  }
  if (!timeline.some((row) => row.when === GAP.deliveryDate)) {
    timeline.push({ when: GAP.deliveryDate, note: "Fill in the delivery date you agree with the client." });
  }
  const proposal = baseProposal(answers, {
    summary: clip(draft.summary, 700),
    scope: scope.length ? scope : [GAP.scope],
    timeline,
    mode: "ai",
  });
  return assertSellable(proposal, answers);
}

export function proposalToHtml(proposal) {
  const scope = proposal.scope.map((item) => `<li>${escapeHtml(item)}</li>`).join("");
  const timeline = proposal.timeline
    .map((row) => `<li><strong>${escapeHtml(row.when)}</strong>: ${escapeHtml(row.note)}</li>`)
    .join("");
  const gaps = proposal.gaps.map((g) => `<li>${escapeHtml(g)}</li>`).join("");
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<title>${escapeHtml(proposal.title)}</title>
<style>
  body{font-family:Georgia,serif;max-width:720px;margin:40px auto;padding:0 20px;color:#1b2838;line-height:1.5}
  h1,h2{font-family:system-ui,sans-serif;color:#2E4266}
  .gap{color:#6C46D1}
  .price{font-size:1.4rem;font-weight:700}
  .note{color:#4a5a70}
</style>
</head>
<body>
  <p class="note">${escapeHtml(proposal.businessName)}</p>
  <h1>${escapeHtml(proposal.title)}</h1>
  <p>Prepared for ${escapeHtml(proposal.preparedFor)} by ${escapeHtml(proposal.preparedBy)}</p>
  <h2>Summary</h2>
  <p>${escapeHtml(proposal.summary)}</p>
  <h2>Scope</h2>
  <ul>${scope}</ul>
  <h2>Timeline</h2>
  <ul>${timeline}</ul>
  <h2>Investment</h2>
  <p class="price">${escapeHtml(proposal.investment.display)}</p>
  <p class="note">${escapeHtml(proposal.investment.note)}</p>
  <h2>Gaps to fill before sending</h2>
  <ul class="gap">${gaps}</ul>
  <p class="note">${escapeHtml(proposal.disclaimer)}</p>
</body>
</html>`;
}

export function proposalContainsInventedCommerce(proposal, answers) {
  const blob = JSON.stringify(proposal);
  const allowed = formatPrice(answers);
  const money = blob.match(/(?:US\$|\$|USD|EUR|GBP|SGD)\s?\d[\d,]*(?:\.\d+)?/gi) || [];
  return money.some((hit) => !allowed.includes(hit.replace(/,/g, "")) && hit !== allowed);
}
