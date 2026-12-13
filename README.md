# Payment Engine Factory: simulation slice

The server reads a versioned simulation state machine, generates ordered-rule and decision-table programs, compares each with an independently authored reference model, and registers passing manifests. Only current, verified server-generated releases are accepted by the simulated bank API. The manifest hashes the spec, generator, interpreter, verifier, server gate, store and lockfile, and records the Node version and bounded results.

PostgreSQL stores outcomes, immutable release manifests and verification evidence, including the intentionally failing control. A keyed HMAC attests release IDs; only current, reverified releases with valid stored attestations are usable. Replay is limited to evidence produced by the current checker and interpreter. An advisory transaction lock serializes same-session, same-ID requests. Run with `DATABASE_URL` and a secret `RELEASE_ATTESTATION_KEY` (at least 32 bytes), then `npm start`. Run `npm test`; set `TEST_DATABASE_URL` to an isolated PostgreSQL database to include restart, parallel duplicate, conflict and gate integration tests.

See [model boundaries](docs/model-boundaries.md). No real payment, bank connection, certification, or full formal proof is involved. This public simulation is not suitable for real data or production payments.
