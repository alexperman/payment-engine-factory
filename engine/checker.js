import { decide } from "./interpreter.js";

// Oracle independently expresses the intended observable semantics.
function reference(prior, p, unknown) {
  const key = JSON.stringify([p.amount,p.debtor,p.creditor]);
  if (p.reconcile === true && !prior) return {status:"not-found",save:false};
  if (prior && prior.payload !== key) return {status:"conflict",save:false};
  if (unknown && prior?.client_state === "outcome-unknown" && p.reconcile) return p.lost ? {status:"outcome-unknown",save:false} : {status:prior.status,save:false,reconcile:true};
  if (unknown && prior?.client_state === "outcome-unknown") return {status:"outcome-unknown",save:false};
  if (prior) return {status:prior.status,save:false};
  if (typeof p.id !== "string" || !p.id || p.id.length > 80 || !Number.isSafeInteger(p.amount) || p.amount <= 0 || typeof p.debtor !== "string" || !p.debtor || typeof p.creditor !== "string" || !p.creditor) return {status:"invalid",save:false};
  return {status:p.fail ? "rejected" : "accepted",save:true,payload:key};
}
export const coverage = Object.freeze({
  "one-settlement-per-id":"bounded reference comparison",
  "replay-original-outcome":"bounded reference comparison",
  "changed-payload-conflicts":"bounded reference comparison",
  "failure-never-settles":"bounded reference comparison",
  "durable-after-restart":"database integration test; not part of bounded checker",
  "unknown-until-reconciled":"bounded reference comparison for outcome-unknown model",
  "unmatched-inquiry-never-pays":"bounded reference comparison including unmatched inquiry"
});
export function replay(program, trace, unknown=!!program.unknown) {
  const actual=new Map(), expected=new Map(), steps=[];
  for(const event of trace) {
    const x=decide(program,actual.get(event.id),event), y=reference(expected.get(event.id),event,unknown);
    steps.push({event,expected:y,actual:x,match:JSON.stringify(x)===JSON.stringify(y)});
    if(x.save) actual.set(event.id,{status:x.status,payload:x.payload,client_state:unknown && event.lost?"outcome-unknown":x.status});
    if(y.save) expected.set(event.id,{status:y.status,payload:y.payload,client_state:unknown && event.lost?"outcome-unknown":y.status});
    if(x.reconcile && actual.has(event.id)) actual.get(event.id).client_state=x.status;
    if(y.reconcile && expected.has(event.id)) expected.get(event.id).client_state=y.status;
  }
  return {steps, matches:steps.every(s=>s.match)};
}
export function verify(program, unknown=!!program.unknown) {
  const base={id:"A",amount:100,debtor:"bank-a",creditor:"bank-b"};
  const events=[base,{...base,lost:true},{...base,reconcile:true},{...base,fail:true},{...base,amount:200},{...base,amount:0},{...base,id:"B"},{...base,id:""}];
  let checked=0, counterexample=null;
  function visit(trace) {
    if(trace.length) {
      checked++;
      const actual=new Map(), expected=new Map();
      for(const event of trace) {
        const x=decide(program,actual.get(event.id),event), y=reference(expected.get(event.id),event,unknown);
        if(JSON.stringify(x)!==JSON.stringify(y)) { counterexample={trace, event, expected:y, actual:x}; return false; }
        if(x.save) actual.set(event.id,{status:x.status,payload:x.payload,client_state:unknown && event.lost?"outcome-unknown":x.status});
        if(y.save) expected.set(event.id,{status:y.status,payload:y.payload,client_state:unknown && event.lost?"outcome-unknown":y.status});
        if(x.reconcile && actual.has(event.id)) actual.get(event.id).client_state=x.status;
        if(y.reconcile && expected.has(event.id)) expected.get(event.id).client_state=y.status;
      }
    }
    if(trace.length===3) return true;
    for(const event of events) if(!visit([...trace,event])) return false;
    return true;
  }
  try { visit([]); } catch(error) { counterexample={error:error.message}; }
  return {passed:!counterexample, modelUnknown:unknown, checked, maxTraceLength:3, alphabetSize:events.length, coverage, counterexample};
}
