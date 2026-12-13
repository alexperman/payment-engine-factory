const mapping = { "changed-payload":"conflict", "recorded":"replay", "invalid":"reject-invalid", "bank-failure":"reject-bank", "otherwise":"accept" };
export function generate(spec) {
  const invariants=["one-settlement-per-id", "replay-original-outcome", "changed-payload-conflicts", "failure-never-settles", "durable-after-restart"];
  if (spec.version !== "simulation-state-machine/1.0.0" || JSON.stringify(spec.states)!==JSON.stringify(["unseen","accepted","rejected"]) || JSON.stringify(spec.invariants)!==JSON.stringify(invariants) || JSON.stringify(spec.transitions) !== JSON.stringify(Object.entries(mapping).map(([when,action]) => ({when,action})))) throw new Error("Unsupported state machine");
  const table = spec.transitions.map(t => [t.when, t.action]);
  return [
    { kind:"ordered-rules/1", rules: spec.transitions.map(t => ({...t})) },
    { kind:"decision-table/1", conditions: table.map(t => t[0]), actions: table.map(t => t[1]) }
  ];
}
