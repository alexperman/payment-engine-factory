import http from "node:http";
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { makeReleases, makeControl, attest, validAttestation, publicKey } from "./releases.js";
import { makeStore } from "./store.js";
import { replay, verify } from "../engine/checker.js";

export async function startServer({ connectionString=process.env.DATABASE_URL, attestationKey=process.env.RELEASE_SIGNING_KEY, port=Number(process.env.PORT || 3000), host="0.0.0.0" }={}) {
  if(!attestationKey) throw new Error("RELEASE_SIGNING_KEY is required");
  const verificationKey=publicKey(attestationKey);
  const store=makeStore(connectionString); await store.init();
  const releases=await makeReleases(attestationKey);
  for(const release of releases) {
    release.evidenceId=await store.recordEvidence(release.id,release.manifest.program,release.manifest.verification,release.manifest.fileHashes);
    if(release.passed) {
      await store.register(release,attest(release.id,attestationKey));
      release.signature=await store.attestation(release.id);
      release.attested=validAttestation(release.id,release.signature,attestationKey);
    }
  }
  const control=makeControl(releases);
  control.evidenceId=await store.recordEvidence(null,control.program,control.verification,releases[0].manifest.fileHashes);
  const oldAgainstNew=verify(releases[0].manifest.program,true);
  const comparisonEvidence=await store.recordEvidence(null,releases[0].manifest.program,oldAgainstNew,releases[0].manifest.fileHashes);
  const review={id:"MVP-UNKNOWN-001",source:"User-requested simulation assumption; see docs/model-boundaries.md",status:"proposed — human approval not recorded",change:"After a lost response, hold outcome unknown until explicit reconciliation; never send the payment twice.",oldCandidateAgainstNew:{...oldAgainstNew,evidenceId:comparisonEvidence},newCandidates:releases.filter(r=>r.manifest.program.unknown).map(r=>({id:r.id,passed:r.passed,evidenceId:r.evidenceId}))};
  const approved=new Map(releases.filter(x=>x.passed && x.attested).map(x=>[x.id,x]));
  const html=await readFile(new URL("../web/index.html",import.meta.url));
  const server=http.createServer(async(req,res)=> {
    const json=(code,data)=>{res.writeHead(code,{"content-type":"application/json","cache-control":"no-store"});res.end(JSON.stringify(data));};
    try {
      const url=new URL(req.url,"http://localhost");
      if(req.method==="GET" && url.pathname==="/") {res.writeHead(200,{"content-type":"text/html; charset=utf-8"});res.end(html);return;}
      if(req.method==="GET" && url.pathname==="/health") {json(200,{ok:true,simulation:true});return;}
      if(req.method==="GET" && url.pathname==="/api/releases") {json(200,{releases,control,verificationKey,signatureFormat:"Ed25519 over UTF-8 simulation-release/2:<release-id>"});return;}
      if(req.method==="GET" && url.pathname==="/api/change-review") {json(200,review);return;}
      const evidenceMatch=url.pathname.match(/^\/api\/evidence\/(\d+)(\/replay)?$/);
      if(req.method==="GET" && evidenceMatch) {
        const evidence=await store.evidence(evidenceMatch[1]); if(!evidence) {json(404,{error:"Evidence not found"});return;}
        if(!evidenceMatch[2]) {json(200,evidence);return;}
        if(!evidence.verification.counterexample?.trace) {json(409,{error:"No counterexample to replay"});return;}
        if(evidence.code_hashes["engine/checker.js"]!==releases[0].manifest.fileHashes["engine/checker.js"] || evidence.code_hashes["engine/interpreter.js"]!==releases[0].manifest.fileHashes["engine/interpreter.js"]) {json(409,{error:"Replay requires the original verifier and interpreter"});return;}
        json(200,{evidenceId:evidenceMatch[1],result:replay(evidence.candidate,evidence.verification.counterexample.trace,evidence.verification.modelUnknown ?? !!evidence.candidate.unknown)});return;
      }
      if(req.method==="POST" && url.pathname==="/api/session") {json(201,{session:randomUUID()});return;}
      const match=url.pathname.match(/^\/api\/session\/([0-9a-f-]{36})(?:\/(payments))?$/);
      if(!match) {json(404,{error:"Not found"});return;}
      const session=match[1];
      if(req.method==="GET" && !match[2]) {json(200,await store.history(session));return;}
      if(req.method==="POST" && match[2]) {
        let body=""; for await(const chunk of req) {body+=chunk; if(body.length>4096) throw new Error("Request too large");}
        const input=JSON.parse(body); const release=approved.get(input.releaseId);
        if(!release) {json(403,{error:"Release gate rejected artifact"});return;}
        const p=input.payment;
        if(!p || typeof p.id!=="string" || !p.id || p.id.length>80 || typeof p.debtor!=="string" || p.debtor.length>80 || typeof p.creditor!=="string" || p.creditor.length>80 || !Number.isSafeInteger(p.amount) || typeof p.fail!=="boolean" && p.fail!==undefined || typeof p.lost!=="boolean" && p.lost!==undefined || typeof p.reconcile!=="boolean" && p.reconcile!==undefined) {json(400,{error:"Invalid simulated message"});return;}
        json(200,await store.submit(session,release,p));return;
      }
      json(405,{error:"Method not allowed"});
    } catch(error) {console.error("simulation request failed:",error.message);json(400,{error:"Simulation request failed"});}
  });
  await new Promise((resolve,reject)=>{server.once("error",reject);server.listen(port,host,resolve);});
  return {server,store,releases,close:async()=>{await new Promise(resolve=>server.close(resolve));await store.close();}};
}
