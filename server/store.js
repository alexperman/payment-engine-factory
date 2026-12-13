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
    },
    async register(release) { if(!release.passed) throw new Error("Release gate blocked candidate"); await pool.query("INSERT INTO sim_releases(id,manifest) VALUES($1,$2) ON CONFLICT DO NOTHING",[release.id,release.manifest]); },
    async submit(session, release, request) {
      const client=await pool.connect();
      try {
        await client.query("BEGIN");
        // Serializes first submissions as well as retries for one session/ID.
        await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",[`${session}:${request.id}`]);
        const found=await client.query("SELECT payload,status,release_id FROM sim_payments WHERE session_id=$1 AND request_id=$2",[session,request.id]);
        const prior=found.rows[0];
        if(prior && prior.release_id!==release.id) throw new Error("Payment belongs to a different release");
        const result=decide(release.manifest.program,prior,request);
        if(result.save) await client.query("INSERT INTO sim_payments(session_id,request_id,payload,status,release_id) VALUES($1,$2,$3,$4,$5)",[session,request.id,result.payload,result.status,release.id]);
        await client.query("INSERT INTO sim_events(session_id,request_id,outcome) VALUES($1,$2,$3)",[session,request.id,result.status]);
        await client.query("COMMIT");
        return {response:request.lost ? "lost" : result.status};
      } catch(error) { await client.query("ROLLBACK"); throw error; } finally { client.release(); }
    },
    async history(session) {
      const payments=await pool.query("SELECT request_id,status,release_id FROM sim_payments WHERE session_id=$1 ORDER BY request_id",[session]);
      const events=await pool.query("SELECT request_id,outcome FROM sim_events WHERE session_id=$1 ORDER BY id",[session]);
      return {payments:payments.rows,events:events.rows};
    },
    close:()=>pool.end()
  };
}
