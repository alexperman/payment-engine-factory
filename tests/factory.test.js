import test from "node:test";
import assert from "node:assert/strict";
import { verifyCandidate, synthesizeCandidates } from "../src/verifier.js";
import { createRuntime } from "../src/runtime.js";

test("safe candidate passes bounded release gate", () => assert.equal(verifyCandidate("idempotent-ledger-v1").release, true));
test("naive candidate is blocked with a counterexample", () => {
  const result = verifyCandidate("naive-reapply-v1");
  assert.equal(result.release, false);
  assert.ok(result.results.find(x => x.id === "duplicate-payment").counterexample);
});
test("lost response retry settles once in safe runtime", () => {
  const runtime = createRuntime();
  runtime.submit({ requestId: "r", amount: 1, debtor: "a", creditor: "b" }, { loseResponse: true });
  runtime.submit({ requestId: "r", amount: 1, debtor: "a", creditor: "b" });
  assert.equal(runtime.snapshot().settlements.length, 1);
});
test("synthesis exposes compareable candidates", () => assert.equal(synthesizeCandidates().length, 2));
