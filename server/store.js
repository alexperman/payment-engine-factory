import pg from "pg";
import { decide } from "../engine/interpreter.js";
import { createHash } from 'node:crypto';
const { Pool }=pg;
export function decisionFingerprint(d) {return createHash('sha256').update(JSON.stringify([String(d.id),d.requirement_id,d.spec_hash,d.release_id,String(d.evidence_id),d.decision,d.reviewer,d.note,new Date(d.created_at).toISOString()])).digest('hex');}
export function sourceFingerprint(s,d) {return createHash('sha256').update(JSON.stringify([String(s.id),s.source_url,s.source_title,s.source_passage,s.source_hash,s.proposed_rule,s.assumptions,s.template,s.spec_hash,String(d.id),d.decision,d.reviewer,d.note,new Date(d.created_at).toISOString()])).digest('hex');}
export function makeStore(connectionString) {
  if(!connectionString) throw new Error("DATABASE_URL is required");
  const pool=new Pool({connectionString,max:5});
  return {
    async init() {
      await pool.query(`CREATE TABLE IF NOT EXISTS sim_releases (id text PRIMARY KEY, manifest jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now());
      CREATE TABLE IF NOT EXISTS sim_payments (session_id uuid NOT NULL, request_id text NOT NULL, payload text NOT NULL, status text NOT NULL, release_id text NOT NULL REFERENCES sim_releases(id), PRIMARY KEY(session_id,request_id));
      CREATE TABLE IF NOT EXISTS sim_events (id bigserial PRIMARY KEY, session_id uuid NOT NULL, request_id text NOT NULL, outcome text NOT NULL, created_at timestamptz NOT NULL DEFAULT now());`);
      await pool.query(`CREATE TABLE IF NOT EXISTS sim_evidence (id bigserial PRIMARY KEY, release_id text, candidate jsonb NOT NULL, verification jsonb NOT NULL, code_hashes jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now());
      CREATE TABLE IF NOT EXISTS sim_attestations (release_id text PRIMARY KEY REFERENCES sim_releases(id), signature text NOT NULL);`);
      await pool.query("ALTER TABLE sim_payments ADD COLUMN IF NOT EXISTS client_state text");
      await pool.query(`CREATE TABLE IF NOT EXISTS review_sessions (token_hash text PRIMARY KEY, expires_at timestamptz NOT NULL);
      CREATE TABLE IF NOT EXISTS review_attempts (bucket text PRIMARY KEY, count integer NOT NULL, expires_at timestamptz NOT NULL);
      CREATE TABLE IF NOT EXISTS review_decisions (id bigserial PRIMARY KEY, requirement_id text NOT NULL, spec_hash text NOT NULL, release_id text NOT NULL, evidence_id bigint NOT NULL, decision text NOT NULL CHECK (decision IN ('approved','rejected')), reviewer text NOT NULL, note text NOT NULL, created_at timestamptz NOT NULL DEFAULT now());
      CREATE TABLE IF NOT EXISTS review_promotions (id bigserial PRIMARY KEY, decision_id bigint NOT NULL REFERENCES review_decisions(id), release_id text NOT NULL, spec_hash text NOT NULL, evidence_id bigint NOT NULL, manifest jsonb NOT NULL, signature text NOT NULL, created_at timestamptz NOT NULL DEFAULT now());
      CREATE TABLE IF NOT EXISTS review_bundles (promotion_id bigint PRIMARY KEY REFERENCES review_promotions(id), bundle jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now());`);
      await pool.query(`CREATE TABLE IF NOT EXISTS source_requirements (id bigserial PRIMARY KEY, source_url text NOT NULL, source_title text NOT NULL, source_passage text NOT NULL, source_hash text NOT NULL, proposed_rule text NOT NULL, assumptions text NOT NULL, template text NOT NULL, spec_hash text NOT NULL, created_at timestamptz NOT NULL DEFAULT now());
      CREATE TABLE IF NOT EXISTS source_requirement_decisions (id bigserial PRIMARY KEY, requirement_id bigint NOT NULL REFERENCES source_requirements(id), decision text NOT NULL CHECK(decision IN ('approved','rejected')), note text NOT NULL, reviewer text NOT NULL, created_at timestamptz NOT NULL DEFAULT now());`);
      await pool.query('ALTER TABLE review_decisions ADD COLUMN IF NOT EXISTS source_requirement_id bigint REFERENCES source_requirements(id); ALTER TABLE review_decisions ADD COLUMN IF NOT EXISTS source_decision_id bigint REFERENCES source_requirement_decisions(id)');
      await pool.query(`CREATE TABLE IF NOT EXISTS runtime_sim_payments (session_id uuid NOT NULL, request_id text NOT NULL, payload text NOT NULL, status text NOT NULL, client_state text, release_id text NOT NULL, PRIMARY KEY(session_id,request_id))`);
    },
    async attempt(bucket) {const r=await pool.query(`INSERT INTO review_attempts(bucket,count,expires_at) VALUES($1,1,now()+interval '15 minutes') ON CONFLICT(bucket) DO UPDATE SET count=CASE WHEN review_attempts.expires_at<now() THEN 1 ELSE review_attempts.count+1 END, expires_at=CASE WHEN review_attempts.expires_at<now() THEN now()+interval '15 minutes' ELSE review_attempts.expires_at END RETURNING count`,[bucket]);return r.rows[0].count<=10;},
    async createSession(hash) {await pool.query("INSERT INTO review_sessions(token_hash,expires_at) VALUES($1,now()+interval '8 hours')",[hash]);},
    async session(hash) {const r=await pool.query("SELECT 1 FROM review_sessions WHERE token_hash=$1 AND expires_at>now()",[hash]);return !!r.rowCount;},
    async deleteSession(hash) {await pool.query("DELETE FROM review_sessions WHERE token_hash=$1",[hash]);},
    async decisions() {const r=await pool.query("SELECT * FROM review_decisions ORDER BY id DESC LIMIT 100");return r.rows;},
    async promotions() {const r=await pool.query("SELECT * FROM review_promotions ORDER BY id DESC LIMIT 100");return r.rows;},
    async sourceRequirements() {return (await pool.query(`SELECT s.*, d.decision, d.id AS decision_id, d.note AS decision_note FROM source_requirements s LEFT JOIN LATERAL (SELECT * FROM source_requirement_decisions WHERE requirement_id=s.id ORDER BY id DESC LIMIT 1) d ON true ORDER BY s.id DESC LIMIT 100`)).rows;},
    async createSourceRequirement(source,specHash) {const h=createHash('sha256').update(source.passage).digest('hex');const r=await pool.query('INSERT INTO source_requirements(source_url,source_title,source_passage,source_hash,proposed_rule,assumptions,template,spec_hash) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *',[source.url,source.title,source.passage,h,source.rule,source.assumptions,'unmatched-status-inquiry',specHash]);return r.rows[0];},
    async sourcePair(id) {const s=(await pool.query('SELECT * FROM source_requirements WHERE id=$1',[id])).rows[0];if(!s)return null;const d=(await pool.query('SELECT * FROM source_requirement_decisions WHERE requirement_id=$1 ORDER BY id DESC LIMIT 1',[id])).rows[0];return {source:s,decision:d};},
    async decideSourceRequirement(id,decision,note) {const c=await pool.connect();try{await c.query('BEGIN');await c.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",['MVP-UNKNOWN-001']);const r=await c.query("INSERT INTO source_requirement_decisions(requirement_id,decision,note,reviewer) SELECT id,$2,$3,'owner access key' FROM source_requirements WHERE id=$1 RETURNING *",[id,decision,note]);await c.query('COMMIT');return r.rows[0];}catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}},
    async decideReview(release,evidenceId,decision,note,sourceId) {
      const c=await pool.connect();try{await c.query('BEGIN');await c.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",['MVP-UNKNOWN-001']);let sid=null,sdid=null;if(release.manifest.program.explicitInquiry){const pair=await c.query(`SELECT s.id,s.spec_hash,d.id AS decision_id,d.decision FROM source_requirements s LEFT JOIN LATERAL (SELECT * FROM source_requirement_decisions WHERE requirement_id=s.id ORDER BY id DESC LIMIT 1) d ON true WHERE s.id=$1`,[sourceId||null]);const s=pair.rows[0];if(!s || s.decision!=='approved' || s.spec_hash!==release.manifest.fileHashes['engine/spec-status-inquiry.json']){await c.query('ROLLBACK');return null;}sid=s.id;sdid=s.decision_id;}const specPath=release.manifest.program.explicitInquiry?'engine/spec-status-inquiry.json':'engine/spec-unknown.json';const r=await c.query("INSERT INTO review_decisions(requirement_id,spec_hash,release_id,evidence_id,decision,reviewer,note,source_requirement_id,source_decision_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *",['MVP-UNKNOWN-001',release.manifest.fileHashes[specPath],release.id,evidenceId,decision,'owner access key',note,sid,sdid]);await c.query('COMMIT');return r.rows[0];}catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
    },
    async promote(release,evidenceId,sign,createBundle) {
      const c=await pool.connect();try {await c.query('BEGIN');await c.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",['MVP-UNKNOWN-001']);
        const r=await c.query("SELECT * FROM review_decisions WHERE requirement_id=$1 ORDER BY id DESC LIMIT 1",['MVP-UNKNOWN-001']);const d=r.rows[0];
        const specPath=release.manifest.program.explicitInquiry?'engine/spec-status-inquiry.json':'engine/spec-unknown.json';
        if(!d || d.decision!=='approved' || d.release_id!==release.id || String(d.evidence_id)!==String(evidenceId) || d.spec_hash!==release.manifest.fileHashes[specPath]) {await c.query('ROLLBACK');return null;}
        let sourcePair=null;if(release.manifest.program.explicitInquiry){const s=(await c.query('SELECT * FROM source_requirements WHERE id=$1',[d.source_requirement_id])).rows[0];const sd=(await c.query('SELECT * FROM source_requirement_decisions WHERE requirement_id=$1 ORDER BY id DESC LIMIT 1',[d.source_requirement_id])).rows[0];if(!s || !sd || sd.decision!=='approved' || String(sd.id)!==String(d.source_decision_id) || s.spec_hash!==d.spec_hash || createHash('sha256').update(s.source_passage).digest('hex')!==s.source_hash){await c.query('ROLLBACK');return null;}sourcePair={source:s,decision:sd};}
        const manifest={schema:'reviewed-simulation-promotion/1',requirementId:d.requirement_id,specHash:d.spec_hash,releaseId:d.release_id,evidenceId:String(d.evidence_id),decisionId:String(d.id),decisionDigest:decisionFingerprint(d)};
        if(sourcePair)manifest.sourceDigest=sourceFingerprint(sourcePair.source,sourcePair.decision);
        const signature=sign(manifest);const out=await c.query('INSERT INTO review_promotions(decision_id,release_id,spec_hash,evidence_id,manifest,signature) VALUES($1,$2,$3,$4,$5,$6) RETURNING *',[d.id,d.release_id,d.spec_hash,d.evidence_id,manifest,signature]);const bundle=await createBundle(d,out.rows[0],sourcePair);await c.query('INSERT INTO review_bundles(promotion_id,bundle) VALUES($1,$2)',[out.rows[0].id,bundle]);await c.query('COMMIT');return out.rows[0];
      }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
    },
    async bundle(id) {const r=await pool.query('SELECT bundle FROM review_bundles WHERE promotion_id=$1',[id]);return r.rows[0]?.bundle;},
    async backup() {
      const c=await pool.connect();try{await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');const tables={};for(const name of ['sim_releases','sim_payments','sim_events','sim_evidence','sim_attestations','source_requirements','source_requirement_decisions','review_decisions','review_promotions','review_bundles','runtime_sim_payments']) tables[name]=(await c.query(`SELECT * FROM ${name}`)).rows;await c.query('COMMIT');return {format:'payment-factory-backup/4',exportedAt:new Date().toISOString(),checksum:createHash('sha256').update(JSON.stringify(tables)).digest('hex'),tables};}catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
    },
    async recordEvidence(releaseId,candidate,verification,hashes) { if(releaseId){const prior=await pool.query("SELECT id FROM sim_evidence WHERE release_id=$1 AND candidate=$2::jsonb AND verification=$3::jsonb AND code_hashes=$4::jsonb ORDER BY id DESC LIMIT 1",[releaseId,candidate,verification,hashes]);if(prior.rowCount)return String(prior.rows[0].id);}const r=await pool.query("INSERT INTO sim_evidence(release_id,candidate,verification,code_hashes) VALUES($1,$2,$3,$4) RETURNING id",[releaseId,candidate,verification,hashes]);return String(r.rows[0].id); },
    async evidence(id) { const r=await pool.query("SELECT id,release_id,candidate,verification,code_hashes,created_at FROM sim_evidence WHERE id=$1",[id]);return r.rows[0]; },
    async register(release,signature) { if(!release.passed) throw new Error("Release gate blocked candidate"); const c=await pool.connect();try {await c.query("BEGIN"); await c.query("INSERT INTO sim_releases(id,manifest) VALUES($1,$2) ON CONFLICT DO NOTHING",[release.id,release.manifest]);await c.query("INSERT INTO sim_attestations(release_id,signature) VALUES($1,$2) ON CONFLICT (release_id) DO NOTHING",[release.id,signature]);await c.query("COMMIT");} catch(e){await c.query("ROLLBACK");throw e;} finally{c.release();} },
    async attestation(id) {const r=await pool.query("SELECT signature FROM sim_attestations WHERE release_id=$1",[id]);return r.rows[0]?.signature;},
    async submit(session, release, request) {
      const client=await pool.connect();
      try {
        await client.query("BEGIN");
        // Serializes first submissions as well as retries for one session/ID.
        await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",[`${session}:${request.id}`]);
        const found=await client.query("SELECT payload,status,release_id,client_state FROM sim_payments WHERE session_id=$1 AND request_id=$2",[session,request.id]);
        const prior=found.rows[0];
        if(prior && prior.release_id!==release.id) throw new Error("Payment belongs to a different release");
        const result=decide(release.manifest.program,prior,request);
        if(result.save) await client.query("INSERT INTO sim_payments(session_id,request_id,payload,status,release_id,client_state) VALUES($1,$2,$3,$4,$5,$6)",[session,request.id,result.payload,result.status,release.id,release.manifest.program.unknown && request.lost ? "outcome-unknown" : result.status]);
        if(result.reconcile) await client.query("UPDATE sim_payments SET client_state=status WHERE session_id=$1 AND request_id=$2",[session,request.id]);
        await client.query("INSERT INTO sim_events(session_id,request_id,outcome) VALUES($1,$2,$3)",[session,request.id,result.status]);
        await client.query("COMMIT");
        return {response:request.lost && result.save ? (release.manifest.program.unknown ? "outcome-unknown" : "lost") : result.status};
      } catch(error) { await client.query("ROLLBACK"); throw error; } finally { client.release(); }
    },
    async history(session) {
      const payments=await pool.query("SELECT request_id,status,client_state,release_id FROM sim_payments WHERE session_id=$1 ORDER BY request_id",[session]);
      const events=await pool.query("SELECT request_id,outcome FROM sim_events WHERE session_id=$1 ORDER BY id",[session]);
      return {payments:payments.rows,events:events.rows};
    },
    close:()=>pool.end()
  };
}
