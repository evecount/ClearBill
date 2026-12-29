// ClearBill core. Node 24 ESM, zero dependencies, no I/O.
//
// Contract:
//   validateAnswers(input)   -> { ok:true, answers } | { ok:false, errors }
//   generateProposal(answers)-> freelancer-voice proposal (deterministic rewrite)
//   generatePreview(answers) -> free preview; first scope item only
//   applyModelDraft(answers, draft) -> sanitized AI draft
//   proposalToHtml(proposal) -> downloadable HTML
//   DISCLAIMER, LIMITS, GAP

export { validateAnswers, LIMITS } from "./validate.mjs";
export {
  generateProposal, generatePreview, proposalToHtml, proposalContainsInventedCommerce,
  applyModelDraft, assertSellable, isVerbatimEcho, extractTimePhrases, asDeliverable,
  DISCLAIMER, GAP, PROPOSAL_VERSION,
} from "./proposal.mjs";
