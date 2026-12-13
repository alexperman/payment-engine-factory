import { createCandidateMachine } from "./runtime.js";

// Independent oracle: no candidate policy flags are read here.
function reference(trace) {
  const seen = new Map(), settlements = [], responses = [];
  for (const r of trace) {
    let status = seen.get(r.id);
    if (!status) {
      const valid = Boolean(r.id && Number.isInteger(r.amount) && r.amount > 0 && r.debtor && r.creditor);
      status = valid && !r.fail ? "accepted" : "rejected";
      if (status === "accepted") settlements.push({ id: r.id, amount: r.amount });
      if (r.id) seen.set(r.id, status);
    }
    responses.push({ response: r.lost ? "lost" : status });
  }
  return { settlements, responses };
}
function run(program, trace) {
  const machine = createCandidateMachine(program);
  const responses = trace.map(r => machine.submit(r));
  return { settlements: machine.snapshot().settlements, responses };
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
export function verify(program, spec) {
  const base = { amount: 100, debtor: "DEMO-A", creditor: "DEMO-B" };
  const alphabet = spec.requestIds.flatMap(id => [
    { ...base, id }, { ...base, id, lost: true }, { ...base, id, fail: true },
    { ...base, id, amount: 0 }, { ...base, id, amount: 200 }
  ]).concat([{ ...base, id: "" }]);
  let checked = 0, counterexample = null;
  function visit(trace) {
    if (trace.length) {
      checked++;
      const expected = reference(trace), actual = run(program, trace);
      if (!same(expected, actual) || !same(actual, run(program, trace))) {
        counterexample = { trace, expected, actual }; return false;
      }
    }
    if (trace.length === spec.maxTraceLength) return true;
    for (const event of alphabet) if (!visit([...trace, event])) return false;
    return true;
  }
  visit([]);
  return { passed: !counterexample, checked, alphabetSize: alphabet.length, maxTraceLength: spec.maxTraceLength, counterexample };
}
