import { test } from "node:test";
import assert from "node:assert/strict";
import {
  validateAnswers, generateProposal, generatePreview, proposalToHtml,
  applyModelDraft, isVerbatimEcho, DISCLAIMER, LIMITS, GAP,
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

test("rewrite writes freelancer voice, deduped deliverables, and brief dates only", () => {
  const answers = validateAnswers(base).answers;
  const proposal = generateProposal(answers);
  assert.match(proposal.summary, /^I will deliver /);
  assert.equal(proposal.summary.includes("Need a landing page and a simple booking form"), false);
  assert.equal(isVerbatimEcho(proposal, answers), false);
  assert.ok(proposal.scope.some((s) => /landing page/i.test(s)));
  assert.ok(proposal.scope.some((s) => /homepage copy rewrite/i.test(s)));
  assert.ok(proposal.scope.some((s) => /booking form/i.test(s)));
  assert.equal(proposal.scope.some((s) => /\.$/.test(s)), false);
  assert.equal(proposal.scope.filter((s) => /booking form/i.test(s)).length, 1);
  assert.equal(proposal.scope.some((s) => /^Need a landing page/i.test(s)), false);
  assert.ok(proposal.timeline.some((t) => /3 weeks/i.test(t.when)));
  assert.ok(proposal.timeline.some((t) => /12 January/i.test(t.when)));
  assert.ok(proposal.timeline.some((t) => t.when === GAP.startDate));
  assert.equal(proposal.investment.display, "SGD 2500");
  assert.equal(proposal.preparedFor, "North Studio");
  assert.equal(proposal.briefRestated, undefined);
});

test("preview shows rewritten summary and one deliverable, not the raw brief", () => {
  const answers = validateAnswers(base).answers;
  const preview = generatePreview(answers);
  const full = generateProposal(answers);
  assert.equal(preview.scopePreview.length, 1);
  assert.equal(preview.scopeCount, full.scope.length);
  assert.equal(preview.timelineLocked, true);
  assert.equal(preview.timeline, undefined);
  assert.equal(preview.scope, undefined);
  assert.equal(preview.investmentDisplay, full.investment.display);
  assert.match(preview.summary, /^I will deliver /);
  assert.notEqual(preview.summary, answers.brief);
  assert.equal(/^Need a landing page/i.test(preview.scopePreview[0]), false);
});

test("HTML download escapes generated text and includes the entered price", () => {
  const answers = validateAnswers({
    ...base,
    brief: BRIEF + "\nNeed a <script>alert(1)</script> contact page for the studio as well.",
  }).answers;
  const html = proposalToHtml(generateProposal(answers));
  assert.match(html, /SGD 2500/);
  assert.equal(html.includes("<script>alert(1)</script>"), false);
  assert.match(html, /Gaps to fill/);
  assert.equal(html.includes("Brief restated"), false);
});

test("generation is deterministic", () => {
  const answers = validateAnswers(base).answers;
  assert.deepEqual(generateProposal(answers), generateProposal(answers));
  assert.equal(DISCLAIMER.length > 20, true);
});

test("AI draft sanitizer drops invented dates and keeps the entered price", () => {
  const answers = validateAnswers(base).answers;
  const proposal = applyModelDraft(answers, {
    summary: "I will deliver a landing page and booking form for North Studio.",
    scope: ["Landing page", "Booking form", "Homepage copy rewrite"],
    timeline: [
      { when: "3 weeks", note: "Launch window named in the brief." },
      { when: "March 2028", note: "Invented date." },
    ],
    investment: { amount: 9999 },
  });
  assert.equal(proposal.investment.amount, 2500);
  assert.equal(proposal.mode, "ai");
  assert.ok(proposal.timeline.some((t) => /3 weeks/i.test(t.when)));
  assert.equal(proposal.timeline.some((t) => /March 2028/i.test(t.when)), false);
});

test("verbatim echo drafts are rejected", () => {
  const answers = validateAnswers(base).answers;
  assert.throws(() => applyModelDraft(answers, {
    summary: answers.brief,
    scope: ["Need a landing page and a simple booking form for the studio."],
    timeline: [],
  }), /echoed the brief/);
});
