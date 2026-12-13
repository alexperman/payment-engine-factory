# Payment Engine Factory — FedNow MVP

A simulation-only demo of a Factory that holds source-traceable model knowledge, releases candidate engines only after an independent **bounded** check, and a separate deterministic Runtime.

## Safety and scope

- No real money, credentials, bank APIs, customer data, or live network connections.
- The FedNow public source provides context only; this is not an implementation of FedNow or a certification claim.
- A release is an MVP gate result, **not** a full proof. See [model boundaries](docs/model-boundaries.md).

## Run checks

```sh
npm test
```

Open `index.html` through a static server or deploy it as a static site. The UI compares the safe idempotent candidate with an intentionally unsafe candidate, then runs duplicate-payment, lost-response, and failure demonstrations.
