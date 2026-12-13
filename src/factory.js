import { formalSpecification } from "./knowledge.js";
import { verify } from "./verifier.js";
import { createCandidateMachine } from "./runtime.js";

// Enumerate all programs in a finite policy language. Independent verification
// selects which satisfy the fixed semantics of the supported specification.
export function generate(spec) {
  const required = ["unique-settlement-per-id", "replay-recorded-outcome", "reject-invalid", "reject-bank-failure", "deterministic"];
  if (spec.domain !== "simulated-payment" || required.some(p => !spec.properties.includes(p)) || spec.properties.length !== required.length) throw new Error("Unsupported or incomplete specification");
  if (!Number.isInteger(spec.maxTraceLength) || spec.maxTraceLength < 1 || spec.maxTraceLength > 3 || !Array.isArray(spec.requestIds) || spec.requestIds.length !== 2 || new Set(spec.requestIds).size !== 2) throw new Error("Unsupported verification bounds");
  const programs = [];
  for (const retries of ["replay", "reapply"]) for (const validation of ["strict", "none"]) for (const failures of ["reject", "accept"]) programs.push(Object.freeze({ language: "payment-policy/1", retries, validation, failures }));
  return programs;
}
export async function fingerprint(value) {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
}
export async function buildFactory(spec = formalSpecification) {
  const specHash = await fingerprint(spec), reports = [];
  for (const program of generate(spec)) {
    const verification = verify(program, spec);
    const artifact = { schema: "payment-engine-artifact/1", specVersion: spec.version, specHash, program };
    reports.push(Object.freeze({ id: await fingerprint(artifact), artifact: Object.freeze(artifact), verification }));
  }
  return reports;
}
// Recheck the artifact and verification on load; ignore caller-supplied claims.
// This gate governs the supported demo API, not a hostile browser-code owner.
export async function openReleasedEngine(artifact, expectedId, spec = formalSpecification) {
  if (await fingerprint(spec) !== await fingerprint(formalSpecification)) throw new Error("Unapproved specification");
  if (artifact.schema !== "payment-engine-artifact/1" || artifact.specVersion !== spec.version || artifact.specHash !== await fingerprint(spec) || expectedId !== await fingerprint(artifact)) throw new Error("Artifact or specification integrity check failed");
  if (!generate(spec).some(p => JSON.stringify(p) === JSON.stringify(artifact.program))) throw new Error("Unknown generated program");
  if (!verify(artifact.program, spec).passed) throw new Error("Release gate blocked this candidate");
  return createCandidateMachine(artifact.program);
}
