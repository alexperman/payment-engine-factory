const mapping = { "changed-payload":"conflict", "recorded":"replay", "invalid":"reject-invalid", "bank-failure":"reject-bank", "otherwise":"accept" };
export function generate(spec) {
  const invariants=["one-settlement-per-id", "replay-original-outcome", "changed-payload-conflicts", "failure-never-settles", "durable-after-restart"];
  const unknown = spec.states.includes("outcome-unknown");
  const explicitInquiry=spec.invariants.includes('unmatched-inquiry-never-pays');
  const allowed={...mapping,"recorded-unknown-and-reconcile":"reconcile","recorded-unknown":"wait-unknown","reconcile-unseen":"reject-not-found"};
  const expectedStates=unknown?["unseen","accepted","rejected","outcome-unknown"]:["unseen","accepted","rejected"];
  const expectedInvariants=unknown?[...invariants,"unknown-until-reconciled",...(explicitInquiry?['unmatched-inquiry-never-pays']:[])]:invariants;
  const required=unknown?["changed-payload","recorded-unknown-and-reconcile","recorded-unknown","recorded",...(explicitInquiry?['reconcile-unseen']:[]),"invalid","bank-failure","otherwise"]:Object.keys(mapping);
  if(typeof spec.version!=="string" || JSON.stringify(spec.states)!==JSON.stringify(expectedStates) || JSON.stringify(spec.invariants)!==JSON.stringify(expectedInvariants) || JSON.stringify(spec.transitions.map(t=>t.when))!==JSON.stringify(required) || spec.transitions.some(t=>allowed[t.when]!==t.action)) throw new Error("Unsupported state machine");
  const table = spec.transitions.map(t => [t.when, t.action]);
  return [
    { kind:"ordered-rules/1", unknown, explicitInquiry, rules: spec.transitions.map(t => ({...t})) },
    { kind:"decision-table/1", unknown, explicitInquiry, conditions: table.map(t => t[0]), actions: table.map(t => t[1]) }
  ];
}
