# Payment Engine Factory: simulation slice

The server reads a versioned simulation state machine, generates ordered-rule and decision-table programs, compares each with an independently authored reference model, and registers passing manifests. Only current, verified server-generated releases are accepted by the simulated bank API. The manifest hashes the spec, generator, interpreter, verifier, server gate, store and lockfile, and records the Node version and bounded results.

PostgreSQL stores outcomes and release manifests. An advisory transaction lock serializes same-session, same-ID requests; duplicate messages replay the recorded result, changed payloads conflict, and simulated bank rejection is recorded. A lost response does not undo the outcome. Run with `DATABASE_URL` and `npm start`. Run `npm test`; set `TEST_DATABASE_URL` to an isolated PostgreSQL database to include restart, parallel duplicate, conflict and gate integration tests.

See [model boundaries](docs/model-boundaries.md). No real payment, bank connection, certification, or full formal proof is involved. This public simulation is not suitable for real data or production payments.
