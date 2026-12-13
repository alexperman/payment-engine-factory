# Payment Engine Factory — simulation MVP

This browser demo synthesizes eight small declarative payment policy programs, checks them against an independent reference model, and only loads passing artifacts through its release API. The artifact and specification have SHA-256 content identifiers. The runtime uses a simulated in-memory ledger; it never connects to a bank or sends real money.

Verification exhaustively explores a finite test alphabet up to three messages, not all possible behavior. It is not FedNow certification or a full proof. The limited language, model, trace bounds, release-gate trust boundary and remaining limitations are described in [model boundaries](docs/model-boundaries.md).

Run `npm test`; serve the repository with a static web server to use the UI. The app requires a modern browser with Web Crypto and `structuredClone`.
