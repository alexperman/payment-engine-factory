import http from 'node:http';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { decide } from '../engine/interpreter.js';
import { verifyBundle } from './verify-bundle.js';

export async function startRuntime({databaseUrl=process.env.DATABASE_URL, factoryUrl=process.env.FACTORY_URL, handoffToken=process.env.RUNTIME_HANDOFF_TOKEN, pinnedKey=process.env.FACTORY_PUBLIC_KEY, port=Number(process.env.PORT||3000), host='0.0.0.0', allowHttpForTest=false}={}) {
  const u=new URL(factoryUrl);if((u.protocol!=='https:'&&!allowHttpForTest) || u.username || u.password || u.pathname!=='/' || u.search || u.hash)throw Error('Invalid factory URL');
  if(!databaseUrl || !handoffToken || handoffToken.length<32 || !pinnedKey)throw Error('Missing runtime configuration');
  const pool=new pg.Pool({connectionString:databaseUrl,max:5});await pool.query(`CREATE TABLE IF NOT EXISTS runtime_sim_payments (session_id uuid NOT NULL, request_id text NOT NULL, payload text NOT NULL, status text NOT NULL, client_state text, release_id text NOT NULL, PRIMARY KEY(session_id,request_id))`);
  async function currentRelease(){
    const response=await fetch(new URL('/api/runtime/bundle',u),{headers:{authorization:`Bearer ${handoffToken}`},redirect:'error',signal:AbortSignal.timeout(10000)});
    if(response.status===404)throw Error('not-approved');
    if(!response.ok)throw Error('factory-handoff-unavailable');
    const length=Number(response.headers.get('content-length')||0);if(length>2000000)throw Error('Bundle too large');
    const text=await response.text();if(text.length>2000000)throw Error('Bundle too large');return verifyBundle(JSON.parse(text),pinnedKey);
  }
  const server=http.createServer(async(req,res)=>{
    res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('X-Frame-Options','DENY');res.setHeader('Cache-Control','no-store');
    const json=(status,data)=>{res.writeHead(status,{'content-type':'application/json'});res.end(JSON.stringify(data));};
    try {
      const url=new URL(req.url,'http://localhost');
      if(req.method==='GET'&&url.pathname==='/'){res.writeHead(200,{'content-type':'text/html; charset=utf-8'});res.end(`<!doctype html><html><head><meta name="viewport" content="width=device-width"><title>Verified Simulation Runtime</title><style>body{font:16px system-ui;background:#0d2720;color:#eaffef;max-width:720px;margin:80px auto;padding:0 24px}pre{white-space:pre-wrap;background:#183e30;padding:18px;border-radius:8px}button{padding:12px;border:0;border-radius:6px;cursor:pointer}</style></head><body><h1>Verified simulation runtime</h1><p>Independent release verification · No real money · No bank connections</p><p id="status">Checking the factory…</p><button id="run">Simulate lost response and reconciliation</button><pre id="out">The runtime waits until an owner approves and promotes a release in the factory.</pre><script>const get=async(u,o)=>{const r=await fetch(u,o),d=await r.json();if(!r.ok)throw Error(d.error);return d};get('/api/status').then(d=>document.querySelector('#status').textContent=d.status==='ready'?'Approved release '+d.releaseId:'Waiting for an approved release').catch(()=>document.querySelector('#status').textContent='Factory unavailable');document.querySelector('#run').onclick=async()=>{const out=document.querySelector('#out');try{const s=await get('/api/session',{method:'POST'}),p={id:'demo-1',amount:100,debtor:'DEMO-A',creditor:'DEMO-B'},send=payment=>get('/api/payments',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({session:s.session,payment})});out.textContent=JSON.stringify({responses:[await send({...p,lost:true}),await send(p),await send({...p,reconcile:true})]},null,2)}catch(e){out.textContent=e.message}};</script></body></html>`);return;}
      if(req.method==='GET'&&url.pathname==='/api/status'){try{const r=await currentRelease();json(200,{status:'ready',releaseId:r.id,simulation:true});}catch(e){json(200,{status:'waiting',reason:e.message==='not-approved'?'awaiting-approval':'handoff-unavailable-or-invalid',simulation:true});}return;}
      if(req.method==='POST'&&url.pathname==='/api/session'){json(201,{session:randomUUID()});return;}
      if(req.method==='POST'&&url.pathname==='/api/payments'){
        let body='';for await(const chunk of req){body+=chunk;if(body.length>4096)throw Error('Request too large');}const input=JSON.parse(body),p=input.payment;
        if(!/^[0-9a-f-]{36}$/.test(input.session||'')||!p||typeof p.id!=='string'||!p.id||p.id.length>80||!Number.isSafeInteger(p.amount)||typeof p.debtor!=='string'||p.debtor.length>80||typeof p.creditor!=='string'||p.creditor.length>80||[p.fail,p.lost,p.reconcile].some(x=>x!==undefined&&typeof x!=='boolean')){json(400,{error:'Invalid simulated request'});return;}
        let release;try{release=await currentRelease();}catch{json(503,{error:'No current independently verified approved release'});return;}
        const c=await pool.connect();try{await c.query('BEGIN');await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[`runtime:${input.session}:${p.id}`]);const found=await c.query('SELECT payload,status,client_state,release_id FROM runtime_sim_payments WHERE session_id=$1 AND request_id=$2',[input.session,p.id]);const prior=found.rows[0];if(prior&&prior.release_id!==release.id)throw Error('Session belongs to another release');const d=decide(release.program,prior,p);if(d.save)await c.query('INSERT INTO runtime_sim_payments(session_id,request_id,payload,status,client_state,release_id) VALUES($1,$2,$3,$4,$5,$6)',[input.session,p.id,d.payload,d.status,p.lost?'outcome-unknown':d.status,release.id]);if(d.reconcile)await c.query('UPDATE runtime_sim_payments SET client_state=status WHERE session_id=$1 AND request_id=$2',[input.session,p.id]);await c.query('COMMIT');json(200,{response:p.lost&&d.save?'outcome-unknown':d.status,releaseId:release.id});}catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}return;
      }
      json(404,{error:'Not found'});
    }catch(e){console.error('Runtime request failed:',e.message);json(400,{error:'Simulation request failed'});}
  });
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,host,resolve);});
  return {server,close:async()=>{await new Promise(r=>server.close(r));await pool.end();}};
}
