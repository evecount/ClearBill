/* ClearBill proposal core. Runs entirely in the browser.
 * Deterministic local rules. No network, no API keys, no server-side AI.
 *
 * Guardrails:
 *  - The only price in the proposal is the figure the freelancer entered.
 *  - No tiers, rates, credentials, contracts, or legal terms are invented.
 *  - Dates and durations appear only when they were found in the brief.
 *  - Missing names, currency, credentials and contact details stay as gaps.
 */
(function (root) {
  const PROPOSAL_VERSION = 2;

  const GAP = Object.freeze({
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

  const DISCLAIMER =
    "ClearBill writes a proposal from the brief you pasted. It does not add prices, rates, tiers, credentials, contracts, or legal terms. Fill every gap before you send this.";

  const LIMITS = Object.freeze({
    briefMin: 40,
    briefMax: 4000,
    nameMax: 80,
    priceMax: 1000000,
  });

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

  function clip(text, max) {
    const limit = max == null ? MAX_ITEM : max;
    const s = String(text || "").replace(/\s+/g, " ").trim();
    if (s.length <= limit) return s;
    return s.slice(0, limit - 1).trim() + "...";
  }

  function sentences(brief) {
    return String(brief)
      .split(/(?<=[.!?])\s+|\n+/)
      .map((s) => s.replace(/^[-*•\d.)\s]+/, "").trim())
      .filter((s) => s.length >= 8);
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

  function extractTimePhrases(brief) {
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

  function asDeliverable(raw) {
    let s = String(raw || "").replace(/\s+/g, " ").trim().replace(/[.!?]+$/, "");
    s = s.replace(/^(please|kindly)\s+/i, "");
    s = s.replace(/^(i need|we need|need|want|looking for)\s+/i, "");
    s = s.replace(/^(a|an|the)\s+/i, "");
    const rewrite = s.match(/^rewrite\s+(?:the\s+)?(.+)$/i);
    if (rewrite) return titleCase(rewrite[1].replace(/[.!?]+$/, "") + " rewrite");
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
    return currency + " " + shown;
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
    if (items.length === 2) return items[0] + " and " + items[1];
    return items.slice(0, -1).join(", ") + ", and " + items[items.length - 1];
  }

  function summaryFrom(answers, scope, times) {
    const who = names(answers);
    const work = scope.filter((item) => item !== GAP.scope).map((item) => item.charAt(0).toLowerCase() + item.slice(1));
    const lead = work.length
      ? "I will deliver " + joinList(work.slice(0, 4)) + " for " + who.clientName + "."
      : "I will confirm the deliverables with " + who.clientName + " before work starts.";
    const timing = times.length
      ? " The brief names " + joinList(times) + "."
      : " The brief does not name a start or delivery date, so those stay as gaps.";
    return lead + timing + " I have not added a price beyond the figure below, and I have left credentials and contact details for you to fill.";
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

  function baseProposal(answers, parts) {
    const who = names(answers);
    return {
      version: PROPOSAL_VERSION,
      mode: parts.mode,
      title: "Proposal for " + who.clientName,
      preparedFor: who.clientName,
      preparedBy: who.freelancerName,
      businessName: who.businessName,
      summary: parts.summary,
      scope: parts.scope,
      timeline: parts.timeline,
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

  function normalizeText(value) {
    return String(value || "").toLowerCase().replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
  }

  function isVerbatimEcho(proposal, answers) {
    const brief = normalizeText(answers.brief);
    const summary = normalizeText(proposal && proposal.summary);
    if (!summary) return true;
    if (summary === brief) return true;
    if (brief.includes(summary) && summary.length > 40) return true;
    const firstSentence = normalizeText(sentences(answers.brief)[0] || "");
    if (firstSentence && summary.startsWith(firstSentence)) return true;
    const scope = Array.isArray(proposal && proposal.scope) ? proposal.scope : [];
    if (scope.some((item) => normalizeText(item) === firstSentence && firstSentence.length > 20)) return true;
    return false;
  }

  const INVENTED_LEGAL = /\b(indemnif|governing law|this agreement|hereinafter|witnesseth)\b/i;
  const INVENTED_CREDENTIAL = /\b(award[- ]winning|certified|years of experience|as seen in)\b/i;

  function assertSellable(proposal, answers) {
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
    if (!proposal.investment || proposal.investment.amount !== answers.price) {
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
      const when = String((row && row.when) || "");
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

  function generateProposal(answers) {
    const scope = extractScope(answers.brief);
    const times = extractTimePhrases(answers.brief);
    const proposal = baseProposal(answers, {
      summary: summaryFrom(answers, scope, times),
      scope,
      timeline: extractTimeline(answers.brief),
      mode: "rewrite",
    });
    return assertSellable(proposal, answers);
  }

  function generatePreview(answers) {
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

  function asNumber(v) {
    if (typeof v === "number") return v;
    if (typeof v === "string" && v.trim() !== "") {
      const cleaned = v.trim().replace(/,/g, "");
      if (Number.isFinite(Number(cleaned))) return Number(cleaned);
    }
    return NaN;
  }

  function cleanName(value, field, errors) {
    if (value === undefined || value === null || value === "") return null;
    if (typeof value !== "string") {
      errors.push(field + " must be text");
      return null;
    }
    const trimmed = value.trim().replace(/\s+/g, " ");
    if (!trimmed) return null;
    if (trimmed.length > LIMITS.nameMax) {
      errors.push(field + " must be at most " + LIMITS.nameMax + " characters");
      return null;
    }
    return trimmed;
  }

  function validateAnswers(input) {
    const errors = [];
    if (!input || typeof input !== "object" || Array.isArray(input)) {
      return { ok: false, errors: ["answers must be an object"] };
    }
    const a = {};

    if (typeof input.brief !== "string") {
      errors.push("brief must be text");
      a.brief = "";
    } else {
      const brief = input.brief.replace(/\r\n/g, "\n").trim();
      if (brief.length < LIMITS.briefMin) {
        errors.push("brief must be at least " + LIMITS.briefMin + " characters");
      }
      if (brief.length > LIMITS.briefMax) {
        errors.push("brief must be at most " + LIMITS.briefMax + " characters");
      }
      a.brief = brief.slice(0, LIMITS.briefMax);
    }

    const price = asNumber(input.price);
    if (!Number.isFinite(price) || price <= 0) {
      errors.push("price must be the amount you want to charge, greater than zero");
    } else if (price > LIMITS.priceMax) {
      errors.push("price must be at most " + LIMITS.priceMax);
    } else {
      a.price = Math.round(price * 100) / 100;
    }

    if (input.currency === undefined || input.currency === null || input.currency === "") {
      a.currency = null;
    } else if (typeof input.currency !== "string" || !/^[A-Za-z]{3}$/.test(input.currency.trim())) {
      errors.push("currency must be a 3-letter code, or left blank");
      a.currency = null;
    } else {
      a.currency = input.currency.trim().toUpperCase();
    }

    a.freelancerName = cleanName(input.freelancerName, "freelancerName", errors);
    a.businessName = cleanName(input.businessName, "businessName", errors);
    a.clientName = cleanName(input.clientName, "clientName", errors);

    return errors.length ? { ok: false, errors } : { ok: true, answers: a };
  }

  function proposalToHtml(proposal) {
    const scope = proposal.scope.map((item) => "<li>" + escapeHtml(item) + "</li>").join("");
    const timeline = proposal.timeline
      .map((row) => "<li><strong>" + escapeHtml(row.when) + "</strong>: " + escapeHtml(row.note) + "</li>")
      .join("");
    const gaps = proposal.gaps.map((g) => "<li>" + escapeHtml(g) + "</li>").join("");
    return "<!DOCTYPE html>\n" +
      "<html lang=\"en\">\n" +
      "<head>\n" +
      "<meta charset=\"UTF-8\">\n" +
      "<title>" + escapeHtml(proposal.title) + "</title>\n" +
      "<style>\n" +
      "  body{font-family:Georgia,serif;max-width:720px;margin:40px auto;padding:0 20px;color:#1b2838;line-height:1.5}\n" +
      "  h1,h2{font-family:system-ui,sans-serif;color:#2E4266}\n" +
      "  .gap{color:#6C46D1}\n" +
      "  .price{font-size:1.4rem;font-weight:700}\n" +
      "  .note{color:#4a5a70}\n" +
      "</style>\n" +
      "</head>\n" +
      "<body>\n" +
      "  <p class=\"note\">" + escapeHtml(proposal.businessName) + "</p>\n" +
      "  <h1>" + escapeHtml(proposal.title) + "</h1>\n" +
      "  <p>Prepared for " + escapeHtml(proposal.preparedFor) + " by " + escapeHtml(proposal.preparedBy) + "</p>\n" +
      "  <h2>Summary</h2>\n" +
      "  <p>" + escapeHtml(proposal.summary) + "</p>\n" +
      "  <h2>Scope</h2>\n" +
      "  <ul>" + scope + "</ul>\n" +
      "  <h2>Timeline</h2>\n" +
      "  <ul>" + timeline + "</ul>\n" +
      "  <h2>Investment</h2>\n" +
      "  <p class=\"price\">" + escapeHtml(proposal.investment.display) + "</p>\n" +
      "  <p class=\"note\">" + escapeHtml(proposal.investment.note) + "</p>\n" +
      "  <h2>Gaps to fill before sending</h2>\n" +
      "  <ul class=\"gap\">" + gaps + "</ul>\n" +
      "  <p class=\"note\">" + escapeHtml(proposal.disclaimer) + "</p>\n" +
      "</body>\n" +
      "</html>";
  }

  root.ClearBillCore = {
    validateAnswers,
    generateProposal,
    generatePreview,
    proposalToHtml,
    extractTimePhrases,
    asDeliverable,
    isVerbatimEcho,
    DISCLAIMER,
    GAP,
    LIMITS,
    PROPOSAL_VERSION,
  };
})(typeof window !== "undefined" ? window : globalThis);
