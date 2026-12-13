import { readFile } from "node:fs/promises";
import { createHash, createPrivateKey, createPublicKey, sign, verify as verifySignature } from "node:crypto";
import { generate } from "../engine/generator.js";
import { verify } from "../engine/checker.js";
const hash = value => createHash("sha256").update(value).digest("hex");
export const boundFiles = ["engine/spec.json","engine/spec-unknown.json","engine/spec-status-inquiry.json","engine/generator.js","engine/interpreter.js","engine/checker.js","server/releases.js","server/store.js","server/auth.js","server/http.js","server/start.js","runtime_server/verify-bundle.js","runtime_server/app.js","runtime_server/start.js","tools/reproduce-bundle.js",".node-version","package.json","package-lock.json"];
export async function releaseSources() {const sources={};for(const file of boundFiles)sources[file]=await readFile(new URL(`../${file}`,import.meta.url),'utf8');return sources;}
export function publicKey(key) { return createPublicKey(createPrivateKey(Buffer.from(key,"base64").toString("utf8"))).export({type:"spki",format:"pem"}).toString(); }
export function attest(id,key) { const privateKey=createPrivateKey(Buffer.from(key,"base64").toString("utf8"));if(privateKey.asymmetricKeyType!=="ed25519")throw Error("Expected an Ed25519 key");return sign(null,Buffer.from(`simulation-release/2:${id}`),privateKey).toString("base64"); }
export function validAttestation(id,signature,key) { try {return verifySignature(null,Buffer.from(`simulation-release/2:${id}`),publicKey(key),Buffer.from(signature,"base64"));} catch {return false;} }
export function canonical(manifest) {return JSON.stringify(manifest,(_k,v)=>v && typeof v==='object' && !Array.isArray(v)?Object.fromEntries(Object.entries(v).sort(([a],[b])=>a.localeCompare(b))):v);}
export function signPromotion(manifest,key) {return sign(null,Buffer.from(canonical(manifest)),createPrivateKey(Buffer.from(key,'base64').toString('utf8'))).toString('base64');}
export async function makeReleases(signingKey) {
  const fileHashes={};
  for(const file of boundFiles) fileHashes[file]=hash(await readFile(new URL(`../${file}`,import.meta.url)));
  const specs=await Promise.all(["engine/spec.json","engine/spec-unknown.json","engine/spec-status-inquiry.json"].map(async file=>JSON.parse(await readFile(new URL(`../${file}`,import.meta.url),"utf8"))));
  return specs.flatMap(spec=>generate(spec).map(program => {
    const result=verify(program,spec.states.includes("outcome-unknown"));
    const manifest={schema:"simulation-release/2",specVersion:spec.version,program,fileHashes,node:process.versions.node,signerKeyFingerprint:signingKey ? hash(publicKey(signingKey)) : null,verification:result};
    return {id:hash(canonical(manifest)),manifest,passed:result.passed};
  }));
}
export function makeControl(releases) {
  const program=structuredClone(releases[0].manifest.program); program.rules[0].action="accept";
  const verification=verify(program);
  return {kind:"negative-control",program,verification};
}
