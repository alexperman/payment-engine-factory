export const knowledgeSources = [
  { id: "FEDNOW-PUB-001", title: "Federal Reserve Financial Services — FedNow Service", url: "https://www.frbservices.org/financial-services/fednow", status: "context only" },
  { id: "MVP-MODEL-001", title: "Simulation model and verification bounds", url: "./docs/model-boundaries.md", status: "modelled assumptions" }
];
export const formalSpecification = Object.freeze({
  version: "fednow-simulation/0.2.0", domain: "simulated-payment",
  properties: Object.freeze(["unique-settlement-per-id", "replay-recorded-outcome", "reject-invalid", "reject-bank-failure", "deterministic"]),
  maxTraceLength: 3, requestIds: Object.freeze(["A", "B"]), sourceId: "MVP-MODEL-001"
});
