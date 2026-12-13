// Verify an exported release against a public key obtained through a trusted channel.
import { readFile } from 'node:fs/promises';
import { createHash, createPublicKey, verify } from 'node:crypto';
const [releaseFile,keyFile]=process.argv.slice(2);
if(!releaseFile || !keyFile) throw Error('Usage: node tools/verify-release.js release.json trusted-public-key.pem');
const release=JSON.parse(await readFile(releaseFile,'utf8'));
const key=createPublicKey(await readFile(keyFile,'utf8'));
const id=createHash('sha256').update(JSON.stringify(release.manifest)).digest('hex');
if(id!==release.id || !verify(null,Buffer.from(`simulation-release/2:${id}`),key,Buffer.from(release.signature,'base64'))) throw Error('Invalid manifest hash or signature');
console.log(`Signature valid for ${id}. This does not establish the trustworthiness of the supplied key or a full proof of behavior.`);
