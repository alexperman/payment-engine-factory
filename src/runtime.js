export const candidates = {
  "idempotent-ledger-v1": {
    id: "idempotent-ledger-v1",
    version: "1.0.0",
    label: "Idempotent ledger",
    strategy: "Records each request ID and replays its recorded outcome on retry."
  },
  "naive-reapply-v1": {
    id: "naive-reapply-v1",
    version: "0.1.0",
    label: "Naive re-apply (intentionally unsafe)",
    strategy: "Applies every accepted message, including retries; included to demonstrate a counterexample."
  }
};

export function createRuntime(candidateId = "idempotent-ledger-v1") {
  if (!candidates[candidateId]) throw new Error(`Unknown candidate: ${candidateId}`);
  const candidate = candidates[candidateId];
  const state = { candidateId, processed: new Map(), settlements: [], events: [] };

  function submit(request, { loseResponse = false } = {}) {
    const input = JSON.parse(JSON.stringify(request));
    const invalid = !input.requestId || !Number.isFinite(input.amount) || input.amount <= 0 || !input.debtor || !input.creditor;
    if (candidateId === "idempotent-ledger-v1" && state.processed.has(input.requestId)) {
      const prior = state.processed.get(input.requestId);
      const outcome = { ...prior, replay: true, response: loseResponse ? "lost" : prior.status };
      state.events.push({ type: "retry", requestId: input.requestId, outcome });
      return outcome;
    }
    const outcome = invalid || input.forceFailure
      ? { requestId: input.requestId, status: "rejected", reason: invalid ? "invalid-request" : "simulated-bank-failure" }
      : { requestId: input.requestId, status: "accepted", settlementId: `sim-${String(state.settlements.length + 1).padStart(4, "0")}` };
    if (outcome.status === "accepted") state.settlements.push({ ...input, settlementId: outcome.settlementId });
    if (candidateId === "idempotent-ledger-v1") state.processed.set(input.requestId, outcome);
    const response = loseResponse ? { ...outcome, response: "lost" } : outcome;
    state.events.push({ type: "submit", requestId: input.requestId, outcome: response });
    return response;
  }

  return {
    submit,
    snapshot: () => ({ candidate, settlements: [...state.settlements], events: [...state.events] })
  };
}
