import pg from "pg";
import { decide } from "../engine/interpreter.js";
const { Pool }=pg;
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
    },
    async recordEvidence(releaseId,candidate,verification,hashes) { const r=await pool.query("INSERT INTO sim_evidence(release_id,candidate,verification,code_hashes) VALUES($1,$2,$3,$4) RETURNING id",[releaseId,candidate,verification,hashes]);return String(r.rows[0].id); },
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
