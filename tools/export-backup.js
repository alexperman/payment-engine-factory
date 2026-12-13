// Local macOS backup client. The keychain holds a read-only export credential.
import { execFileSync } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
const destination=process.argv[2];if(!destination || !destination.startsWith('/'))throw Error('Supply an absolute new output filename');
const token=execFileSync('/usr/bin/security',['find-generic-password','-s','payment-engine-factory-backup','-a','codex','-w'],{encoding:'utf8'}).trim();
const response=await fetch('https://payment-engine-factory-simulation.onrender.com/api/backup/export',{headers:{authorization:`Bearer ${token}`},redirect:'error',signal:AbortSignal.timeout(90000)});
if(!response.ok)throw Error(`Backup export failed with HTTP ${response.status}`);const text=await response.text();if(text.length>50000000)throw Error('Backup exceeds 50 MB');const data=JSON.parse(text);
if(data.format!=='payment-factory-backup/4' || createHash('sha256').update(JSON.stringify(data.tables)).digest('hex')!==data.checksum)throw Error('Backup integrity check failed');
await writeFile(destination,text,{mode:0o600,flag:'wx'});console.log(`Verified backup saved: ${destination}`);
