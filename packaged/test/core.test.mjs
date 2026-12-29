import { test } from "node:test";
import assert from "node:assert/strict";
import {
  validateAnswers, generateProposal, generatePreview, proposalToHtml,
  DISCLAIMER, LIMITS, GAP,
} from "../src/core/index.mjs";

const BRIEF = [
  "Need a landing page and a simple booking form for the studio.",
  "- Rewrite the homepage copy",
  "- Add a booking form",
  "- Launch in 3 weeks",
  "Please start after 12 January.",
].join("\n");

const base = {
  brief: BRIEF,
  price: 2500,
  currency: "SGD",
  freelancerName: "Alex Chen",
  businessName: "Chen Studio",
  clientName: "North Studio",
};

test("validateAnswers accepts the contract shape and drops unknown fields", () => {
  const v = validateAnswers({ ...base, hacker: "x", inventedRate: 99 });
  assert.equal(v.ok, true);
  assert.equal(v.answers.hacker, undefined);
  assert.equal(v.answers.inventedRate, undefined);
  assert.equal(v.answers.price, 2500);
  assert.equal(v.answers.currency, "SGD");
});

test("validateAnswers rejects a short brief, a missing price, and an oversized brief", () => {
  assert.equal(validateAnswers({ ...base, brief: "too short" }).ok, false);
  assert.equal(validateAnswers({ ...base, price: "" }).ok, false);
  assert.equal(validateAnswers({ ...base, price: 0 }).ok, false);
  assert.equal(validateAnswers({ ...base, price: -10 }).ok, false);
  assert.equal(validateAnswers({ ...base, brief: "x".repeat(LIMITS.briefMax + 1) }).ok, false);
  assert.equal(validateAnswers({ ...base, currency: "dollars" }).ok, false);
  assert.equal(validateAnswers(null).ok, false);
});

test("numeric price strings are accepted; names are optional and become gaps", () => {
  const v = validateAnswers({
    brief: BRIEF, price: "2,500.50", currency: "", freelancerName: "  ",
  });
  assert.equal(v.ok, true);
  assert.equal(v.answers.price, 2500.5);
  assert.equal(v.answers.currency, null);
  assert.equal(v.answers.freelancerName, null);
});

test("proposal uses only the entered price and leaves visible gaps", () => {
  const answers = validateAnswers({ brief: BRIEF, price: 1800 }).answers;
  const proposal = generateProposal(answers);
  assert.equal(proposal.investment.amount, 1800);
  assert.equal(proposal.investment.display, `${GAP.currency} 1800`);
  assert.ok(proposal.gaps.includes(GAP.freelancerName));
  assert.ok(proposal.gaps.includes(GAP.clientName));
  assert.ok(proposal.gaps.includes(GAP.credentials));
  assert.ok(proposal.gaps.includes(GAP.paymentTerms));
  assert.match(proposal.disclaimer, /does not add prices/);
  const blob = JSON.stringify(proposal);
  assert.equal(blob.includes("3000"), false);
  assert.equal(/MVP Core|Growth|Full Pilot|investmentTiers/i.test(blob), false);
  assert.equal(/indemnif|governing law|this agreement/i.test(blob), false);
});

test("scope comes from brief bullets; timeline keeps brief dates plus gaps", () => {
  const answers = validateAnswers(base).answers;
  const proposal = generateProposal(answers);
  assert.ok(proposal.scope.some((s) => /booking form/i.test(s)));
  assert.ok(proposal.scope.length >= 3);
  assert.ok(proposal.timeline.some((t) => /3 weeks/i.test(t.when)));
  assert.ok(proposal.timeline.some((t) => t.when === GAP.startDate));
  assert.equal(proposal.investment.display, "SGD 2500");
  assert.equal(proposal.preparedFor, "North Studio");
});

test("preview shows one scope item and withholds the full timeline", () => {
  const answers = validateAnswers(base).answers;
  const preview = generatePreview(answers);
  const full = generateProposal(answers);
  assert.equal(preview.scopePreview.length, 1);
  assert.equal(preview.scopeCount, full.scope.length);
  assert.equal(preview.timelineLocked, true);
  assert.equal(preview.timeline, undefined);
  assert.equal(preview.scope, undefined);
  assert.equal(preview.investmentDisplay, full.investment.display);
});

test("HTML download escapes brief text and includes the entered price", () => {
  const answers = validateAnswers({
    ...base,
    brief: BRIEF + "\n<script>alert(1)</script> extra words here for length.",
  }).answers;
  const html = proposalToHtml(generateProposal(answers));
  assert.match(html, /SGD 2500/);
  assert.equal(html.includes("<script>alert(1)</script>"), false);
  assert.match(html, /&lt;script&gt;/);
  assert.match(html, /Gaps to fill/);
});

test("generation is deterministic", () => {
  const answers = validateAnswers(base).answers;
  assert.deepEqual(generateProposal(answers), generateProposal(answers));
  assert.equal(DISCLAIMER.length > 20, true);
});
