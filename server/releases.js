import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { generate } from "../engine/generator.js";
import { verify } from "../engine/checker.js";
const hash = value => createHash("sha256").update(value).digest("hex");
const boundFiles = ["engine/spec.json","engine/generator.js","engine/interpreter.js","engine/checker.js","server/releases.js","server/store.js","server/http.js","package-lock.json"];
export async function makeReleases() {
  const fileHashes={};
  for(const file of boundFiles) fileHashes[file]=hash(await readFile(new URL(`../${file}`,import.meta.url)));
  const spec=JSON.parse(await readFile(new URL("../engine/spec.json",import.meta.url),"utf8"));
  return generate(spec).map(program => {
    const result=verify(program);
    const manifest={schema:"simulation-release/1",specVersion:spec.version,program,fileHashes,node:process.versions.node,verification:result};
    return {id:hash(JSON.stringify(manifest)),manifest,passed:result.passed};
  });
}
