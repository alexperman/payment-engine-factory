// Restores only into an empty, explicitly selected, separate database.
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import pg from 'pg';
import { makeStore } from '../server/store.js';
const names=['sim_releases','sim_payments','sim_events','sim_evidence','sim_attestations','review_decisions','review_promotions','review_bundles','runtime_sim_payments'];
const path=process.argv[2], url=process.env.RESTORE_DATABASE_URL;
if(!path || !url || process.env.CONFIRM_EMPTY_RESTORE!=='yes') throw Error('Specify backup file, RESTORE_DATABASE_URL, and CONFIRM_EMPTY_RESTORE=yes for a separate empty database');
const backup=JSON.parse(await readFile(path,'utf8'));
const version=Number(backup.format?.split('/')[1]);const expected=version===1?names.slice(0,-2):version===2?names.slice(0,-1):names;
if(![1,2,3].includes(version) || JSON.stringify(Object.keys(backup.tables))!==JSON.stringify(expected) || expected.some(n=>!Array.isArray(backup.tables[n])) || createHash('sha256').update(JSON.stringify(backup.tables)).digest('hex')!==backup.checksum) throw Error('Invalid backup or checksum');
if(version===1)backup.tables.review_bundles=[];if(version<3)backup.tables.runtime_sim_payments=[];
const store=makeStore(url);await store.init();await store.close();const client=new pg.Client({connectionString:url});await client.connect();
try {await client.query('BEGIN');for(const name of names){const r=await client.query(`SELECT EXISTS(SELECT 1 FROM ${name} LIMIT 1) AS occupied`);if(r.rows[0].occupied) throw Error(`Refusing to restore into non-empty table ${name}`);}
 for(const name of names) if(backup.tables[name].length) await client.query(`INSERT INTO ${name} SELECT * FROM json_populate_recordset(NULL::${name}, $1::json)`,[JSON.stringify(backup.tables[name])]);
 for(const name of ['sim_events','sim_evidence','review_decisions','review_promotions']) await client.query(`SELECT setval(pg_get_serial_sequence('${name}','id'), COALESCE((SELECT MAX(id) FROM ${name}),1), EXISTS(SELECT 1 FROM ${name}))`);
 await client.query('COMMIT');console.log('Restore completed into the selected empty database.');
}catch(e){await client.query('ROLLBACK');throw e;}finally{await client.end();}
