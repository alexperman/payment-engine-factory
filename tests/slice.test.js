import test from "node:test";
import assert from "node:assert/strict";
import { makeReleases, attest, validAttestation } from "../server/releases.js";
import { verify, replay } from "../engine/checker.js";
import { startServer } from "../server/http.js";
import { generate } from "../engine/generator.js";
import { readFile } from "node:fs/promises";
import { generateKeyPairSync, createPublicKey, verify as verifySignature } from "node:crypto";
const pair=generateKeyPairSync('ed25519');
const key=Buffer.from(pair.privateKey.export({type:'pkcs8',format:'pem'})).toString('base64');

test("generated structures pass independent reference; mutant returns replayable trace", async()=>{
 const releases=await makeReleases(); assert.equal(releases.length,4);
 assert.deepEqual(releases.map(r=>r.manifest.program.kind),["ordered-rules/1","decision-table/1","ordered-rules/1","decision-table/1"]);
 assert.ok(releases.every(r=>r.passed && r.manifest.verification.checked===584));
 assert.equal(verify(releases[0].manifest.program,true).passed,false);
 const mutant=structuredClone(releases[0].manifest.program); mutant.rules[0].action="accept";
 const result=verify(mutant);assert.equal(result.passed,false);assert.ok(result.counterexample.trace.length);
 assert.equal(replay(mutant,result.counterexample.trace).matches,false);
 const sig=attest(releases[0].id,key);
 assert.equal(validAttestation(releases[0].id,sig,key),true);assert.equal(validAttestation(releases[1].id,sig,key),false);
});
test("changed or unsupported invariants cannot silently pass",async()=>{
 const spec=JSON.parse(await readFile(new URL('../engine/spec.json',import.meta.url),'utf8'));
 spec.invariants.push('unverified-property');assert.throws(()=>generate(spec),/Unsupported/);
});

test("database gate, retry, concurrency and restart recovery",{skip:!process.env.TEST_DATABASE_URL},async()=>{
 let app=await startServer({connectionString:process.env.TEST_DATABASE_URL,attestationKey:key,port:0,host:"127.0.0.1"});
 let base=`http://127.0.0.1:${app.server.address().port}`;
 const get=async(path,body)=>{const response=await fetch(base+path,body?{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)}:{});return {status:response.status,data:await response.json()};};
 try {
  const factory=(await get("/api/releases")).data, releases=factory.releases;
  assert.ok(releases.every(r=>r.attested && r.evidenceId));
  assert.ok(verifySignature(null,Buffer.from(`simulation-release/2:${releases[0].id}`),createPublicKey(factory.verificationKey),Buffer.from(releases[0].signature,'base64')));
  const review=(await get('/api/change-review')).data;assert.equal(review.oldCandidateAgainstNew.passed,false);assert.ok(review.newCandidates.every(x=>x.passed));
  assert.equal((await get(`/api/evidence/${review.oldCandidateAgainstNew.evidenceId}/replay`)).data.result.matches,false);
  const evidence=await get(`/api/evidence/${factory.control.evidenceId}`); assert.equal(evidence.data.verification.passed,false);
  const replayed=await get(`/api/evidence/${factory.control.evidenceId}/replay`);assert.equal(replayed.data.result.matches,false);
  const release=releases[0].id,session=(await get("/api/session",{})).data.session;
  const payment={id:"payment",amount:100,debtor:"a",creditor:"b"};
  const submit=(p,id=release)=>get(`/api/session/${session}/payments`,{releaseId:id,payment:p});
  assert.equal((await submit(payment,"unapproved")).status,403);
  assert.equal((await submit({...payment,lost:true})).data.response,"lost");
  await app.close();app=await startServer({connectionString:process.env.TEST_DATABASE_URL,attestationKey:key,port:0,host:"127.0.0.1"});base=`http://127.0.0.1:${app.server.address().port}`;
  assert.equal((await get(`/api/evidence/${factory.control.evidenceId}`)).status,200);
  assert.equal((await get(`/api/evidence/${factory.control.evidenceId}/replay`)).data.result.matches,false);
  const results=await Promise.all([submit(payment),submit(payment)]);assert.ok(results.every(x=>x.data.response==="accepted"));
  assert.equal((await submit({...payment,amount:101})).data.response,"conflict");
  const history=(await get(`/api/session/${session}`)).data;assert.equal(history.payments.length,1);assert.equal(history.events.length,4);
  const newRelease=releases.find(x=>x.manifest.program.unknown).id, newSession=(await get('/api/session',{})).data.session;
  const submitNew=p=>get(`/api/session/${newSession}/payments`,{releaseId:newRelease,payment:p});
  assert.equal((await submitNew({...payment,lost:true})).data.response,'outcome-unknown');
  assert.equal((await submitNew(payment)).data.response,'outcome-unknown');
  assert.equal((await submitNew({...payment,reconcile:true,lost:true})).data.response,'outcome-unknown');
  await app.close();app=await startServer({connectionString:process.env.TEST_DATABASE_URL,attestationKey:key,port:0,host:'127.0.0.1'});base=`http://127.0.0.1:${app.server.address().port}`;
  assert.equal((await submitNew({...payment,reconcile:true})).data.response,'accepted');
  assert.equal((await get(`/api/session/${newSession}`)).data.payments.length,1);
 } finally {await app.close();}
});
