// Generated programs are data interpreted by this simulated execution target.
export function createCandidateMachine(program) {
  const seen = new Map(), settlements = [], events = [];
  return {
    submit(input) {
      const request = { ...input };
      let result;
      if (program.retries === "replay" && seen.has(request.id)) result = { ...seen.get(request.id) };
      else {
        const invalid = !request.id || !Number.isInteger(request.amount) || request.amount <= 0 || !request.debtor || !request.creditor;
        const rejected = (program.validation === "strict" && invalid) || (program.failures === "reject" && request.fail === true);
        result = { status: rejected ? "rejected" : "accepted" };
        if (!rejected) settlements.push({ id: request.id, amount: request.amount });
        if (program.retries === "replay" && request.id) seen.set(request.id, result);
      }
      events.push({ request, outcome: { ...result }, response: request.lost ? "lost" : result.status });
      return { response: request.lost ? "lost" : result.status };
    },
    snapshot() { return { settlements: settlements.map(x => ({ ...x })), events: events.map(x => structuredClone(x)) }; }
  };
}
