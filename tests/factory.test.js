import test from "node:test";
import assert from "node:assert/strict";
import { buildFactory, generate, openReleasedEngine } from "../src/factory.js";
import { formalSpecification } from "../src/knowledge.js";

test("search generates eight policies and independently finds the passing one", async () => {
  const reports = await buildFactory();
  assert.equal(reports.length, 8);
  assert.equal(reports.filter(x => x.verification.passed).length, 1);
  assert.equal(reports.find(x => x.verification.passed).verification.checked, 1463);
  assert.ok(reports.filter(x => !x.verification.passed).every(x => x.verification.counterexample));
});
test("gate blocks failed and modified artifacts", async () => {
  const reports = await buildFactory();
  const blocked = reports.find(x => !x.verification.passed), good = reports.find(x => x.verification.passed);
  await assert.rejects(openReleasedEngine(blocked.artifact, blocked.id), /blocked/);
  const altered = structuredClone(good.artifact); altered.program.retries = "reapply";
  await assert.rejects(openReleasedEngine(altered, good.id), /integrity/);
  const changedSpec = { ...formalSpecification, version: "changed" };
  await assert.rejects(openReleasedEngine(good.artifact, good.id, changedSpec), /specification/);
});
test("released runtime replays lost response without a second settlement", async () => {
  const good = (await buildFactory()).find(x => x.verification.passed);
  const runtime = await openReleasedEngine(good.artifact, good.id);
  const payment = { id: "x", amount: 100, debtor: "a", creditor: "b" };
  assert.deepEqual(runtime.submit({ ...payment, lost: true }), { response: "lost" });
  assert.deepEqual(runtime.submit(payment), { response: "accepted" });
  assert.equal(runtime.snapshot().settlements.length, 1);
});
test("unsupported or incomplete specifications fail closed", () => {
  assert.throws(() => generate({ ...formalSpecification, properties: [] }), /Unsupported/);
  assert.throws(() => generate({ ...formalSpecification, maxTraceLength: 4 }), /bounds/);
});
