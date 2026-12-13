import { readFile } from "node:fs/promises";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { generate } from "../engine/generator.js";
import { verify } from "../engine/checker.js";
const hash = value => createHash("sha256").update(value).digest("hex");
const boundFiles = ["engine/spec.json","engine/generator.js","engine/interpreter.js","engine/checker.js","server/releases.js","server/store.js","server/http.js","server/start.js","package.json","package-lock.json"];
export function attest(id,key) { if(!key || Buffer.byteLength(key)<32) throw new Error("RELEASE_ATTESTATION_KEY must have at least 32 bytes"); return createHmac("sha256",key).update(`simulation-release/2:${id}`).digest("hex"); }
export function validAttestation(id,signature,key) { const expected=Buffer.from(attest(id,key),"hex"); if(typeof signature!=="string" || !/^[0-9a-f]{64}$/.test(signature)) return false; return timingSafeEqual(expected,Buffer.from(signature,"hex")); }
export async function makeReleases() {
  const fileHashes={};
  for(const file of boundFiles) fileHashes[file]=hash(await readFile(new URL(`../${file}`,import.meta.url)));
  const spec=JSON.parse(await readFile(new URL("../engine/spec.json",import.meta.url),"utf8"));
  return generate(spec).map(program => {
    const result=verify(program);
    const manifest={schema:"simulation-release/2",specVersion:spec.version,program,fileHashes,node:process.versions.node,verification:result};
    return {id:hash(JSON.stringify(manifest)),manifest,passed:result.passed};
  });
}
export function makeControl(releases) {
  const program=structuredClone(releases[0].manifest.program); program.rules[0].action="accept";
  const verification=verify(program);
  return {kind:"negative-control",program,verification};
}
