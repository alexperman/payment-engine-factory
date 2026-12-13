/**
 * Traceable, deliberately small knowledge core. Source entries describe the
 * provenance of the model; they do not claim to reproduce the FedNow rules.
 */
export const knowledgeSources = [
  {
    id: "FEDNOW-PUB-001",
    title: "Federal Reserve Financial Services — FedNow Service",
    url: "https://www.frbservices.org/financial-services/fednow",
    use: "Public service context; this MVP does not implement the service protocol.",
    status: "context-only"
  },
  {
    id: "MVP-MODEL-001",
    title: "MVP payment safety model",
    url: "local:docs/model-boundaries.md",
    use: "Defines simulated request IDs, outcomes, failures, and bounded checks.",
    status: "modelled"
  }
];

export const formalSpecification = {
  version: "fednow-mvp-spec/0.1.0",
  scope: "Simulated, deterministic payment messages only",
  requirements: [
    { id: "REQ-IDEMPOTENCY", sourceIds: ["MVP-MODEL-001"], text: "The same request ID settles at most once." },
    { id: "REQ-RETRY", sourceIds: ["MVP-MODEL-001"], text: "A retry after a lost response returns the recorded outcome without a second settlement." },
    { id: "REQ-FAIL-CLOSED", sourceIds: ["MVP-MODEL-001"], text: "A rejected or malformed request records no settlement." },
    { id: "REQ-DETERMINISM", sourceIds: ["MVP-MODEL-001"], text: "The same ordered inputs yield the same state and output." }
  ],
  limits: [
    "Bounded model checking covers the scenario traces stated by the verifier only.",
    "This is not a proof of all behaviors, production readiness, FedNow conformance, or Federal Reserve certification.",
    "No real money, customer information, bank connection, or live FedNow endpoint is used."
  ]
};
