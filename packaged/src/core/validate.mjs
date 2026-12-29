// Answer validation and normalisation. Zero dependencies, deterministic.
//
// Normalisation rules (documented because the server stores the result):
//  - Unknown fields are dropped. Only the contract shape is returned.
//  - brief is required, trimmed, and capped.
//  - price is the freelancer's own figure. It is required. The generator
//    never invents a price, a rate, or a tier.
//  - Optional names are trimmed and capped. Empty names become null so the
//    proposal can leave a visible gap.
//  - currency is a 3-letter code the freelancer typed, or null for a gap.

export const LIMITS = Object.freeze({
  briefMin: 40,
  briefMax: 4000,
  nameMax: 80,
  priceMax: 1_000_000,
});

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
    errors.push(`${field} must be text`);
    return null;
  }
  const trimmed = value.trim().replace(/\s+/g, " ");
  if (!trimmed) return null;
  if (trimmed.length > LIMITS.nameMax) {
    errors.push(`${field} must be at most ${LIMITS.nameMax} characters`);
    return null;
  }
  return trimmed;
}

export function validateAnswers(input) {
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
      errors.push(`brief must be at least ${LIMITS.briefMin} characters`);
    }
    if (brief.length > LIMITS.briefMax) {
      errors.push(`brief must be at most ${LIMITS.briefMax} characters`);
    }
    a.brief = brief.slice(0, LIMITS.briefMax);
  }

  const price = asNumber(input.price);
  if (!Number.isFinite(price) || price <= 0) {
    errors.push("price must be the amount you want to charge, greater than zero");
  } else if (price > LIMITS.priceMax) {
    errors.push(`price must be at most ${LIMITS.priceMax}`);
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
