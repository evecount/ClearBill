// ClearBill core. Node 24 ESM, zero dependencies, no I/O, deterministic.
//
// Contract:
//   validateAnswers(input)   -> { ok:true, answers } | { ok:false, errors }
//   generateProposal(answers)-> full structured proposal
//   generatePreview(answers) -> free preview; first scope item only
//   proposalToHtml(proposal) -> downloadable HTML
//   DISCLAIMER, LIMITS, GAP

export { validateAnswers, LIMITS } from "./validate.mjs";
export {
  generateProposal, generatePreview, proposalToHtml, proposalContainsInventedCommerce,
  DISCLAIMER, GAP, PROPOSAL_VERSION,
} from "./proposal.mjs";
