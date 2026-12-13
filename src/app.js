import { knowledgeSources, formalSpecification } from "./knowledge.js";
import { candidates, createRuntime } from "./runtime.js";
import { synthesizeCandidates } from "./verifier.js";

const root = document.querySelector("#app");
const esc = value => String(value).replace(/[&<>]/g, c => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;" })[c]);
const request = id => ({ requestId: id, amount: 17.25, debtor: "DEMO-ALPHA", creditor: "DEMO-BETA" });

function card(title, body) { return `<section class="card"><h2>${title}</h2>${body}</section>`; }
function render() {
  const reports = synthesizeCandidates();
  root.innerHTML = `
    <header><p class="eyebrow">SIMULATED · NO REAL MONEY · NO BANK CONNECTIONS</p><h1>Payment Engine Factory</h1><p>Factory produces and independently bounded-checks candidate engines. Runtime executes a selected candidate deterministically.</p></header>
    <div class="warning"><strong>Important boundary:</strong> this demo is not FedNow certified and the checks below are bounded scenario checks, not complete formal proofs.</div>
    <main>
      ${card("Factory release gate", reports.map(({ candidate, verification }) => `<article class="candidate ${verification.release ? "pass" : "fail"}"><h3>${esc(candidate.label)} <span>${verification.release ? "RELEASED" : "BLOCKED"}</span></h3><p>${esc(candidate.strategy)}</p><p>Version ${candidate.version} · ${verification.specVersion}</p><ul>${verification.results.map(r => `<li>${r.passed ? "✓" : "✕"} ${r.id}${r.counterexample ? " — counterexample found" : ""}</li>`).join("")}</ul></article>`).join(""))}
      ${card("Deterministic Runtime", `<p>Choose a candidate and run fixed simulated event traces.</p><label>Candidate <select id="candidate">${Object.values(candidates).map(c => `<option value="${c.id}">${esc(c.label)}</option>`).join("")}</select></label><div class="actions"><button data-scenario="duplicate">Duplicate payment</button><button data-scenario="lost">Lost response + retry</button><button data-scenario="failure">Simulated failure</button></div><pre id="output">Choose a scenario to execute.</pre>`)}
      ${card("Source-traceable knowledge core", `<p>Specification: <code>${formalSpecification.version}</code></p><ul>${formalSpecification.requirements.map(r => `<li><strong>${r.id}</strong> — ${esc(r.text)} <em>(${r.sourceIds.join(", ")})</em></li>`).join("")}</ul><h3>Sources</h3><ul>${knowledgeSources.map(s => `<li><a href="${s.url.startsWith("http") ? s.url : "#boundaries"}">${esc(s.id)}</a> — ${esc(s.title)} (${esc(s.status)})</li>`).join("")}</ul><p id="boundaries">${formalSpecification.limits.map(esc).join(" ")}</p>`)}
    </main>`;
  document.querySelectorAll("button").forEach(button => button.addEventListener("click", () => runScenario(button.dataset.scenario)));
}
function runScenario(kind) {
  const runtime = createRuntime(document.querySelector("#candidate").value);
  if (kind === "duplicate") { runtime.submit(request("demo-duplicate")); runtime.submit(request("demo-duplicate")); }
  if (kind === "lost") { runtime.submit(request("demo-lost"), { loseResponse: true }); runtime.submit(request("demo-lost")); }
  if (kind === "failure") runtime.submit({ ...request("demo-failure"), forceFailure: true });
  document.querySelector("#output").textContent = JSON.stringify(runtime.snapshot(), null, 2);
}
render();
