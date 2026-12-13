export function actionFor(program, facts) {
  if (program.kind === "ordered-rules/1") {
    for (const rule of program.rules) if (facts[rule.when]) return rule.action;
  } else if (program.kind === "decision-table/1") {
    const index = program.conditions.findIndex(condition => facts[condition]);
    if (index >= 0) return program.actions[index];
  }
  throw new Error("Invalid generated program");
}
export function payload(request) { return JSON.stringify([request.amount, request.debtor, request.creditor]); }
export function decide(program, prior, request) {
  const fingerprint = payload(request);
  const valid = typeof request.id === "string" && request.id.length > 0 && request.id.length <= 80 && Number.isSafeInteger(request.amount) && request.amount > 0 && typeof request.debtor === "string" && !!request.debtor && typeof request.creditor === "string" && !!request.creditor;
  if(request.reconcile === true && !prior && !program.explicitInquiry) return {status:"not-found", save:false};
  const action = actionFor(program, {"changed-payload":!!prior && prior.payload !== fingerprint, "recorded-unknown-and-reconcile":!!prior && prior.client_state === "outcome-unknown" && request.reconcile === true, "recorded-unknown":!!prior && prior.client_state === "outcome-unknown", "recorded":!!prior, "reconcile-unseen":request.reconcile===true&&!prior, "invalid":!valid, "bank-failure":request.fail === true, "otherwise":true});
  if (action === "reject-not-found") return {status:"not-found",save:false};
  if (action === "conflict") return {status:"conflict", save:false};
  if (action === "reconcile") return request.lost ? {status:"outcome-unknown",save:false} : {status:prior.status, save:false, reconcile:true};
  if (action === "wait-unknown") return {status:"outcome-unknown", save:false};
  if (action === "replay") return {status:prior.status, save:false};
  if (action === "reject-invalid") return {status:"invalid", save:false};
  if (action === "reject-bank") return {status:"rejected", save:true, payload:fingerprint};
  if (action === "accept") return {status:"accepted", save:true, payload:fingerprint};
  throw new Error("Unknown action");
}
