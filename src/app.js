import { formalSpecification, knowledgeSources } from "./knowledge.js";
import { buildFactory, openReleasedEngine } from "./factory.js";

const root = document.querySelector("#app");
const esc = value => String(value).replace(/[&<>"']/g, c => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" })[c]);
const card = (title, body) => `<section class="card"><h2>${title}</h2>${body}</section>`;
const reports = await buildFactory();
const released = reports.filter(r => r.verification.passed);
root.innerHTML = `
  <header><p class="eyebrow">SIMULATED · NO REAL MONEY · NO BANK CONNECTIONS</p><h1>Payment Engine Factory</h1><p>Generate policy programs, test them against an independent model, and load a passing artifact.</p></header>
  <div class="warning"><strong>Simulation only.</strong> The bounded checks are not a full proof, FedNow conformance assessment, or certification. State lasts only for each demonstration.</div>
  <main>
    ${card("Factory and release gate", `<p>Generated ${reports.length} programs from policy choices. Each is compared to an independent reference across traces of up to ${formalSpecification.maxTraceLength} messages. The passing candidate completes ${released[0]?.verification.checked ?? 0} traces; failures stop at the first counterexample.</p>${reports.map((r, i) => `<article class="candidate ${r.verification.passed ? "pass" : "fail"}"><h3>Candidate ${i + 1} <span>${r.verification.passed ? "ELIGIBLE" : "BLOCKED"}</span></h3><p><code>${esc(JSON.stringify(r.artifact.program))}</code></p><p>Artifact SHA-256: <code>${r.id}</code></p><p>${r.verification.checked} traces checked</p>${r.verification.counterexample ? `<details><summary>View counterexample</summary><pre>${esc(JSON.stringify(r.verification.counterexample, null, 2))}</pre></details>` : ""}</article>`).join("")}`)}
    ${card("Released runtime", `<p>Only candidates passing the gate can be loaded here. Each button starts a fresh simulated ledger.</p><label>Eligible artifact <select id="candidate">${released.map(r => `<option value="${r.id}">${r.id.slice(0, 16)}…</option>`).join("")}</select></label><div class="actions"><button data-scenario="duplicate">Duplicate payment</button><button data-scenario="lost">Lost response + retry</button><button data-scenario="failure">Simulated failure</button></div><pre id="output">Choose a scenario.</pre>`)}
    ${card("Specification and sources", `<p>Specification <code>${esc(formalSpecification.version)}</code>: ${esc(formalSpecification.properties.join(", "))}.</p><ul>${knowledgeSources.map(s => `<li><a href="${esc(s.url)}">${esc(s.id)}</a> — ${esc(s.title)} (${esc(s.status)})</li>`).join("")}</ul><p>The FedNow link provides context only. All executable requirements are modelled assumptions described in the simulation model.</p>`)}
  </main>`;
document.querySelectorAll("button").forEach(button => button.addEventListener("click", async () => {
  const report = released.find(r => r.id === document.querySelector("#candidate").value);
  const out = document.querySelector("#output");
  try {
    const runtime = await openReleasedEngine(report.artifact, report.id);
    const payment = { id: "demo-1", amount: 1725, debtor: "DEMO-A", creditor: "DEMO-B" };
    const responses = [];
    if (button.dataset.scenario === "duplicate") { responses.push(runtime.submit(payment)); responses.push(runtime.submit(payment)); }
    if (button.dataset.scenario === "lost") { responses.push(runtime.submit({ ...payment, lost: true })); responses.push(runtime.submit(payment)); }
    if (button.dataset.scenario === "failure") responses.push(runtime.submit({ ...payment, fail: true }));
    out.textContent = JSON.stringify({ responses, simulator: runtime.snapshot() }, null, 2);
  } catch (error) { out.textContent = error.message; }
}));
