// Deterministic proposal builder. Zero dependencies, no I/O, no AI.
//
// Guardrails:
//  - The only price in the proposal is the figure the freelancer entered.
//  - No tiers, rates, credentials, contracts, or legal terms are invented.
//  - Missing names, dates, currency, credentials and contact details stay
//    as visible gaps for the freelancer to fill.
//  - Scope and timeline items are taken from the brief, not made up.

export const PROPOSAL_VERSION = 1;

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
});

export const DISCLAIMER =
  "ClearBill restates the brief you pasted. It does not add prices, rates, tiers, credentials, contracts, or legal terms. Fill every gap before you send this.";

const MAX_SCOPE = 8;
const MAX_TIMELINE = 6;
const MAX_ITEM = 220;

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
    const key = item.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return out;
}

function extractScope(brief) {
  const bullets = bulletLines(brief);
  const source = bullets.length
    ? [...bullets, ...sentences(brief)]
    : sentences(brief);
  const items = uniqueKeepOrder(source.map((s) => clip(s))).slice(0, MAX_SCOPE);
  if (!items.length) {
    return ["[Scope item: paste the work the client asked for]"];
  }
  return items;
}

const TIME_RE =
  /\b(\d+\s*(?:day|days|week|weeks|month|months)|(?:by|before|after|from|until)\s+[A-Za-z0-9 ,/-]{3,40}|(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+\d{1,2}(?:,?\s*\d{4})?|\d{4}-\d{2}-\d{2}|q[1-4]\s*\d{0,4})\b/gi;

function extractTimeline(brief) {
  const found = [];
  const text = String(brief);
  let match;
  const re = new RegExp(TIME_RE.source, "gi");
  while ((match = re.exec(text)) && found.length < MAX_TIMELINE) {
    found.push(clip(match[0], 80));
  }
  const items = uniqueKeepOrder(found).map((when) => ({
    when,
    note: "Taken from the brief. Confirm this date or duration before you send.",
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

function summaryFrom(brief) {
  const parts = sentences(brief).slice(0, 3).map((s) => clip(s, 280));
  if (!parts.length) return clip(brief, 280);
  return parts.join(" ");
}

export function generateProposal(answers) {
  const who = names(answers);
  const scope = extractScope(answers.brief);
  const timeline = extractTimeline(answers.brief);
  const priceLabel = formatPrice(answers);
  const gaps = [];
  if (!answers.freelancerName) gaps.push(GAP.freelancerName);
  if (!answers.businessName) gaps.push(GAP.businessName);
  if (!answers.clientName) gaps.push(GAP.clientName);
  if (!answers.currency) gaps.push(GAP.currency);
  gaps.push(GAP.credentials, GAP.contact, GAP.startDate, GAP.deliveryDate, GAP.paymentTerms);

  return {
    version: PROPOSAL_VERSION,
    title: `Proposal for ${who.clientName}`,
    preparedFor: who.clientName,
    preparedBy: who.freelancerName,
    businessName: who.businessName,
    summary: summaryFrom(answers.brief),
    briefRestated: clip(answers.brief, 1200),
    scope,
    timeline,
    investment: {
      label: "Your price",
      amount: answers.price,
      currency: answers.currency,
      display: priceLabel,
      note: "This is the price you entered. ClearBill did not add a rate, a tier, or a second figure.",
    },
    gaps,
    fillIn: [
      { field: "credentials", value: GAP.credentials },
      { field: "contact", value: GAP.contact },
      { field: "paymentTerms", value: GAP.paymentTerms },
    ],
    disclaimer: DISCLAIMER,
  };
}

export function generatePreview(answers) {
  const full = generateProposal(answers);
  return {
    version: full.version,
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
  <h2>Brief restated</h2>
  <p>${escapeHtml(proposal.briefRestated)}</p>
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
