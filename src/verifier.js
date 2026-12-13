import { createRuntime, candidates } from "./runtime.js";
import { formalSpecification } from "./knowledge.js";

const payment = (requestId, extras = {}) => ({ requestId, amount: 17.25, debtor: "DEMO-ALPHA", creditor: "DEMO-BETA", ...extras });

const scenarios = [
  {
    id: "duplicate-payment",
    requirement: "REQ-IDEMPOTENCY",
    run: runtime => { runtime.submit(payment("dup-1")); runtime.submit(payment("dup-1")); return runtime.snapshot().settlements.length <= 1; },
    expected: "At most one settlement for duplicate request ID"
  },
  {
    id: "lost-response-retry",
    requirement: "REQ-RETRY",
    run: runtime => { runtime.submit(payment("lost-1"), { loseResponse: true }); runtime.submit(payment("lost-1")); return runtime.snapshot().settlements.length === 1; },
    expected: "Retry after lost response does not settle twice"
  },
  {
    id: "simulated-bank-failure",
    requirement: "REQ-FAIL-CLOSED",
    run: runtime => { runtime.submit(payment("fail-1", { forceFailure: true })); return runtime.snapshot().settlements.length === 0; },
    expected: "Failure settles nothing"
  }
];

export function verifyCandidate(candidateId) {
  const results = scenarios.map(scenario => {
    const runtime = createRuntime(candidateId);
    const passed = scenario.run(runtime);
    return { id: scenario.id, requirement: scenario.requirement, expected: scenario.expected, passed, counterexample: passed ? null : runtime.snapshot() };
  });
  const release = results.every(result => result.passed);
  return {
    candidate: candidates[candidateId],
    specVersion: formalSpecification.version,
    bounded: true,
    release,
    results,
    releaseNote: release ? "Eligible for this MVP release gate only." : "Blocked: a bounded counterexample was found."
  };
}

export function synthesizeCandidates() {
  return Object.values(candidates).map(candidate => ({ candidate, verification: verifyCandidate(candidate.id) }));
}
