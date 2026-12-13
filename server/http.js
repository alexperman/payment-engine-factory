import http from "node:http";
import { readFile } from "node:fs/promises";
import { randomUUID, verify as verifySignature } from "node:crypto";
import { makeReleases, makeControl, attest, validAttestation, publicKey, signPromotion, releaseSources } from "./releases.js";
import { makeStore, decisionFingerprint, sourceFingerprint } from "./store.js";
import { replay, verify } from "../engine/checker.js";
import { cookie, digest, newSession, sameOrigin, tokenMatches } from './auth.js';
const canonical=x=>JSON.stringify(x,(_k,v)=>v && typeof v==='object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a],[b])=>a.localeCompare(b))) : v);

export async function startServer({ connectionString=process.env.DATABASE_URL, attestationKey=process.env.RELEASE_SIGNING_KEY, reviewToken=process.env.REVIEW_ACCESS_TOKEN, runtimeToken=process.env.RUNTIME_HANDOFF_TOKEN, backupToken=process.env.BACKUP_EXPORT_TOKEN, origin=process.env.REVIEW_ORIGIN || process.env.RENDER_EXTERNAL_URL, port=Number(process.env.PORT || 3000), host="0.0.0.0" }={}) {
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
  const reviewHtml=await readFile(new URL('../web/review.html',import.meta.url));
  async function approvedRelease() {
    const decisions=await store.decisions(),promotions=await store.promotions(),d=decisions[0],p=promotions.find(x=>String(x.decision_id)===String(d?.id));const release=approved.get(p?.release_id);
    const expected=p && d && {schema:'reviewed-simulation-promotion/1',requirementId:'MVP-UNKNOWN-001',specHash:p.spec_hash,releaseId:p.release_id,evidenceId:String(p.evidence_id),decisionId:String(p.decision_id),decisionDigest:decisionFingerprint(d)};
    if(release?.manifest.program.explicitInquiry){const pair=await store.sourcePair(d.source_requirement_id);if(!pair?.decision || pair.decision.decision!=='approved' || String(pair.decision.id)!==String(d.source_decision_id) || pair.source.spec_hash!==d.spec_hash || digest(pair.source.source_passage)!==pair.source.source_hash)return null;expected.sourceDigest=sourceFingerprint(pair.source,pair.decision);}
    const specPath=release?.manifest.program.explicitInquiry?'engine/spec-status-inquiry.json':'engine/spec-unknown.json';
    if(!d || d.decision!=='approved' || !p || !release || d.release_id!==p.release_id || d.spec_hash!==p.spec_hash || String(d.evidence_id)!==String(p.evidence_id) || p.spec_hash!==release.manifest.fileHashes[specPath] || String(p.evidence_id)!==release.evidenceId || canonical(p.manifest)!==canonical(expected) || !verifySignature(null,Buffer.from(canonical(p.manifest)),verificationKey,Buffer.from(p.signature,'base64'))) return null;
    const ev=await store.evidence(release.evidenceId);if(!ev || canonical(ev.verification)!==canonical(release.manifest.verification) || canonical(ev.candidate)!==canonical(release.manifest.program) || canonical(ev.code_hashes)!==canonical(release.manifest.fileHashes))return null;
    return {release,promotion:p,decision:d,evidence:ev};
  }
  const server=http.createServer(async(req,res)=> {
    res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('X-Frame-Options','DENY');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('Strict-Transport-Security','max-age=31536000');res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
    const json=(code,data)=>{res.writeHead(code,{"content-type":"application/json","cache-control":"no-store"});res.end(JSON.stringify(data));};
    try {
      const url=new URL(req.url,"http://localhost");
      if(req.method==="GET" && url.pathname==="/") {res.writeHead(200,{"content-type":"text/html; charset=utf-8"});res.end(html);return;}
      if(req.method==='GET' && url.pathname==='/review') {res.writeHead(200,{'content-type':'text/html; charset=utf-8','cache-control':'no-store'});res.end(reviewHtml);return;}
      if(req.method==='GET' && url.pathname==='/api/backup/export') {
        const bearer=(req.headers.authorization||'').replace(/^Bearer /,'');if(!tokenMatches(bearer,backupToken)){json(401,{error:'Backup authentication required'});return;}
        json(200,await store.backup());return;
      }
      if(req.method==='GET' && url.pathname==='/api/runtime/bundle') {
        const bearer=(req.headers.authorization||'').replace(/^Bearer /,'');if(!tokenMatches(bearer,runtimeToken)){json(401,{error:'Runtime authentication required'});return;}
        const selected=await approvedRelease();const bundle=selected && await store.bundle(selected.promotion.id);if(!bundle){json(404,{error:'No current approved bundle'});return;}
        json(200,bundle);return;
      }
      if(url.pathname.startsWith('/api/private/')) {
        if(req.method!=='GET' && !sameOrigin(req,origin)) {json(403,{error:'Origin not allowed'});return;}
        if(req.method==='POST' && url.pathname==='/api/private/login') {
          const allowed=await store.attempt(digest(req.socket.remoteAddress || 'unknown'));if(!allowed){json(429,{error:'Too many attempts; try again later'});return;}
          let body='';for await(const chunk of req){body+=chunk;if(body.length>2048)throw Error('Request too large');}const input=JSON.parse(body);
          if(!tokenMatches(input.token,reviewToken)){json(401,{error:'Invalid access key'});return;}
          const token=newSession();await store.createSession(digest(token+reviewToken));res.setHeader('Set-Cookie',`review_session=${token}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=28800`);json(200,{reviewer:'owner access key',expiresInHours:8});return;
        }
        const token=cookie(req);if(!reviewToken || !/^[0-9a-f]{64}$/.test(token) || !await store.session(digest(token+reviewToken))){json(401,{error:'Authentication required'});return;}
        if(req.method==='POST' && url.pathname==='/api/private/logout'){await store.deleteSession(digest(token+reviewToken));res.setHeader('Set-Cookie','review_session=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0');json(200,{ok:true});return;}
        if(req.method==='GET' && url.pathname==='/api/private/review'){json(200,{review,releases:releases.filter(r=>r.manifest.program.unknown),decisions:await store.decisions(),promotions:await store.promotions()});return;}
        if(req.method==='GET' && url.pathname==='/api/private/source-requirements') {const candidates=releases.filter(r=>r.manifest.program.explicitInquiry);json(200,{requirements:await store.sourceRequirements(),candidates,example:{old:'Unmatched status inquiry already returns not-found through a hard-coded guard.',proposed:'The same no-payment behavior is now an explicit modeled transition; outcome-unknown remains unchanged.',sourceStatus:'User-provided passages are not automatically verified against a source.'}});return;}
        if(req.method==='POST' && url.pathname==='/api/private/source-requirements') {let body='';for await(const chunk of req){body+=chunk;if(body.length>7000)throw Error('Request too large');}const x=JSON.parse(body);let u;try{u=new URL(x.url);}catch{}if(!u || u.protocol!=='https:' || u.username || u.password || ['title','passage','rule','assumptions'].some(k=>typeof x[k]!=='string'||!x[k].trim()||x[k].length>1200) || x.url.length>1000 || x.rule!=='An unmatched status inquiry must return not-found and never create a payment.'){json(400,{error:'Provide an HTTPS source and all fields; only the displayed rule is supported'});return;}const r=releases.find(z=>z.manifest.program.explicitInquiry);json(201,{requirement:await store.createSourceRequirement(x,r.manifest.fileHashes['engine/spec-status-inquiry.json'])});return;}
        const sourceDecision=url.pathname.match(/^\/api\/private\/source-requirements\/(\d+)\/decision$/);
        if(req.method==='POST'&&sourceDecision){let body='';for await(const chunk of req){body+=chunk;if(body.length>2048)throw Error('Request too large');}const x=JSON.parse(body);if(!['approved','rejected'].includes(x.decision)||typeof x.note!=='string'||x.note.length>1000){json(400,{error:'Invalid decision'});return;}const d=await store.decideSourceRequirement(sourceDecision[1],x.decision,x.note);if(!d){json(404,{error:'Requirement not found'});return;}json(201,{decision:d});return;}
        if(req.method==='GET' && url.pathname==='/api/private/approved-release') {
          const selected=await approvedRelease();if(!selected){json(404,{error:'No current approved release'});return;}json(200,{...selected,verificationKey});return;
        }
        const archived=url.pathname.match(/^\/api\/private\/bundles\/(\d+)$/);if(req.method==='GET'&&archived){const bundle=await store.bundle(archived[1]);if(!bundle){json(404,{error:'Bundle not found'});return;}json(200,bundle);return;}
        if(req.method==='GET' && url.pathname==='/api/private/backup'){res.setHeader('Content-Disposition','attachment; filename="payment-factory-backup.json"');json(200,await store.backup());return;}
        if(req.method==='POST' && ['/api/private/decision','/api/private/promote'].includes(url.pathname)) {
          let body='';for await(const chunk of req){body+=chunk;if(body.length>4096)throw Error('Request too large');}const input=JSON.parse(body);const release=approved.get(input.releaseId);
          if(!release || !release.manifest.program.unknown || String(input.evidenceId)!==release.evidenceId){json(409,{error:'Candidate or evidence is not current and verified'});return;}
          const ev=await store.evidence(release.evidenceId);const result=verify(release.manifest.program,true);
          if(!ev || !result.passed || canonical(ev.candidate)!==canonical(release.manifest.program) || canonical(ev.verification)!==canonical(release.manifest.verification) || canonical(ev.code_hashes)!==canonical(release.manifest.fileHashes) || ev.release_id!==release.id || !validAttestation(release.id,await store.attestation(release.id),attestationKey)){json(409,{error:'Evidence or signature failed verification'});return;}
          if(url.pathname.endsWith('/decision')){if(!['approved','rejected'].includes(input.decision) || typeof input.note!=='string' || input.note.length>1000){json(400,{error:'Invalid decision'});return;}const decision=await store.decideReview(release,release.evidenceId,input.decision,input.note,input.sourceRequirementId);if(!decision){json(409,{error:'Approve a matching source requirement first'});return;}json(201,{decision});return;}
          const sources=await releaseSources();const promotion=await store.promote(release,release.evidenceId,m=>signPromotion(m,attestationKey),async(decision,promoted,sourceRequirement)=>({schema:'simulation-release-bundle/1',release:{id:release.id,manifest:release.manifest,signature:release.signature},promotion:{manifest:promoted.manifest,signature:promoted.signature},decision,evidence:ev,sources,...(sourceRequirement?{sourceRequirement}:{})}));if(!promotion){json(409,{error:'Latest review must approve this exact release and evidence'});return;}json(201,{promotion,verificationKey});return;
        }
        json(404,{error:'Not found'});return;
      }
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
