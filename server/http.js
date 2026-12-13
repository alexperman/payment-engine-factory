import http from "node:http";
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { makeReleases } from "./releases.js";
import { makeStore } from "./store.js";

export async function startServer({ connectionString=process.env.DATABASE_URL, port=Number(process.env.PORT || 3000), host="0.0.0.0" }={}) {
  const store=makeStore(connectionString); await store.init();
  const releases=await makeReleases();
  for(const release of releases) if(release.passed) await store.register(release);
  const approved=new Map(releases.filter(x=>x.passed).map(x=>[x.id,x]));
  const html=await readFile(new URL("../web/index.html",import.meta.url));
  const server=http.createServer(async(req,res)=> {
    const json=(code,data)=>{res.writeHead(code,{"content-type":"application/json","cache-control":"no-store"});res.end(JSON.stringify(data));};
    try {
      const url=new URL(req.url,"http://localhost");
      if(req.method==="GET" && url.pathname==="/") {res.writeHead(200,{"content-type":"text/html; charset=utf-8"});res.end(html);return;}
      if(req.method==="GET" && url.pathname==="/health") {json(200,{ok:true,simulation:true});return;}
      if(req.method==="GET" && url.pathname==="/api/releases") {json(200,{releases});return;}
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
        if(!p || typeof p.id!=="string" || !p.id || p.id.length>80 || typeof p.debtor!=="string" || p.debtor.length>80 || typeof p.creditor!=="string" || p.creditor.length>80 || !Number.isSafeInteger(p.amount) || typeof p.fail!=="boolean" && p.fail!==undefined || typeof p.lost!=="boolean" && p.lost!==undefined) {json(400,{error:"Invalid simulated message"});return;}
        json(200,await store.submit(session,release,p));return;
      }
      json(405,{error:"Method not allowed"});
    } catch(error) {console.error("simulation request failed:",error.message);json(400,{error:"Simulation request failed"});}
  });
  await new Promise((resolve,reject)=>{server.once("error",reject);server.listen(port,host,resolve);});
  return {server,store,releases,close:async()=>{await new Promise(resolve=>server.close(resolve));await store.close();}};
}
