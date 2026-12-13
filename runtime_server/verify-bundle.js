import { createHash, createPublicKey, verify as signatureValid } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { verify as check } from '../engine/checker.js';
const hash=s=>createHash('sha256').update(s).digest('hex');
const stable=x=>JSON.stringify(x,(_k,v)=>v && typeof v==='object' && !Array.isArray(v)?Object.fromEntries(Object.entries(v).sort(([a],[b])=>a.localeCompare(b))):v);
const fingerprint=d=>hash(JSON.stringify([String(d.id),d.requirement_id,d.spec_hash,d.release_id,String(d.evidence_id),d.decision,d.reviewer,d.note,new Date(d.created_at).toISOString()]));
const sourceFingerprint=(s,d)=>hash(JSON.stringify([String(s.id),s.source_url,s.source_title,s.source_passage,s.source_hash,s.proposed_rule,s.assumptions,s.template,s.spec_hash,String(d.id),d.decision,d.reviewer,d.note,new Date(d.created_at).toISOString()]));
export async function verifyBundle(bundle,pinnedKey) {
  if(!bundle || bundle.schema!=='simulation-release-bundle/1' || !pinnedKey)throw Error('Invalid bundle or missing trusted key');
  const {release,promotion,decision,evidence,sources}=bundle; const m=release?.manifest,p=promotion?.manifest;
  const publicKey=createPublicKey(pinnedKey);
  if(publicKey.asymmetricKeyType!=='ed25519' || hash(pinnedKey)!==m?.signerKeyFingerprint)throw Error('Signing key mismatch');
  const id=hash(stable(m));if(release.id!==id || !signatureValid(null,Buffer.from(`simulation-release/2:${id}`),publicKey,Buffer.from(release.signature||'','base64')))throw Error('Invalid release signature');
  const specPath=m.program.explicitInquiry?'engine/spec-status-inquiry.json':'engine/spec-unknown.json';
  if(!p || p.schema!=='reviewed-simulation-promotion/1' || p.releaseId!==id || p.specHash!==m.fileHashes[specPath] || p.evidenceId!==String(evidence?.id) || p.decisionId!==String(decision?.id) || p.decisionDigest!==fingerprint(decision) || decision.decision!=='approved' || decision.release_id!==id || String(decision.evidence_id)!==p.evidenceId || decision.spec_hash!==p.specHash || decision.requirement_id!==p.requirementId || !signatureValid(null,Buffer.from(stable(p)),publicKey,Buffer.from(promotion.signature||'','base64')))throw Error('Invalid approval or promotion signature');
  if(m.program.explicitInquiry){const s=bundle.sourceRequirement?.source,d=bundle.sourceRequirement?.decision;if(!s||!d||d.decision!=='approved'||String(d.requirement_id)!==String(s.id)||String(d.id)!==String(decision.source_decision_id)||String(s.id)!==String(decision.source_requirement_id)||s.spec_hash!==p.specHash||hash(s.source_passage)!==s.source_hash||p.sourceDigest!==sourceFingerprint(s,d))throw Error('Invalid source requirement approval');}
  if(evidence.release_id!==id || stable(evidence.candidate)!==stable(m.program) || stable(evidence.verification)!==stable(m.verification) || stable(evidence.code_hashes)!==stable(m.fileHashes) || !m.verification.passed)throw Error('Evidence mismatch');
  if(!sources || stable(Object.keys(sources).sort())!==stable(Object.keys(m.fileHashes).sort()))throw Error('Incomplete source bundle');
  for(const [name,expected] of Object.entries(m.fileHashes)) if(typeof sources[name]!=='string' || hash(sources[name])!==expected)throw Error('Source fingerprint mismatch');
  for(const name of ['engine/interpreter.js','engine/checker.js','runtime_server/verify-bundle.js','runtime_server/app.js','runtime_server/start.js','package-lock.json','.node-version']) if(hash(await readFile(new URL(`../${name}`,import.meta.url)))!==m.fileHashes[name])throw Error('Runtime code does not match approved bundle');
  if(m.node!==process.versions.node)throw Error('Runtime Node version does not match approved release');
  if(!check(m.program,true).passed)throw Error('Independent runtime check failed');
  return {id,program:m.program,promotionId:p.decisionId};
}
