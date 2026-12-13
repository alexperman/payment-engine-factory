import test from "node:test";
import assert from "node:assert/strict";
import { makeReleases } from "../server/releases.js";
import { verify } from "../engine/checker.js";
import { startServer } from "../server/http.js";

test("generated structures pass independent reference; mutant returns replayable trace", async()=>{
 const releases=await makeReleases(); assert.equal(releases.length,2);
 assert.deepEqual(releases.map(r=>r.manifest.program.kind),["ordered-rules/1","decision-table/1"]);
 assert.ok(releases.every(r=>r.passed && r.manifest.verification.checked===399));
 const mutant=structuredClone(releases[0].manifest.program); mutant.rules[0].action="accept";
 const result=verify(mutant);assert.equal(result.passed,false);assert.ok(result.counterexample.trace.length);
});

test("database gate, retry, concurrency and restart recovery",{skip:!process.env.TEST_DATABASE_URL},async()=>{
 let app=await startServer({connectionString:process.env.TEST_DATABASE_URL,port:0,host:"127.0.0.1"});
 let base=`http://127.0.0.1:${app.server.address().port}`;
 const get=async(path,body)=>{const response=await fetch(base+path,body?{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)}:{});return {status:response.status,data:await response.json()};};
 try {
  const releases=(await get("/api/releases")).data.releases;
  const release=releases[0].id,session=(await get("/api/session",{})).data.session;
  const payment={id:"payment",amount:100,debtor:"a",creditor:"b"};
  const submit=(p,id=release)=>get(`/api/session/${session}/payments`,{releaseId:id,payment:p});
  assert.equal((await submit(payment,"unapproved")).status,403);
  assert.equal((await submit({...payment,lost:true})).data.response,"lost");
  await app.close();app=await startServer({connectionString:process.env.TEST_DATABASE_URL,port:0,host:"127.0.0.1"});base=`http://127.0.0.1:${app.server.address().port}`;
  const results=await Promise.all([submit(payment),submit(payment)]);assert.ok(results.every(x=>x.data.response==="accepted"));
  assert.equal((await submit({...payment,amount:101})).data.response,"conflict");
  const history=(await get(`/api/session/${session}`)).data;assert.equal(history.payments.length,1);assert.equal(history.events.length,4);
 } finally {await app.close();}
});
