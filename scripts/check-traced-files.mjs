// Fails when a route reads a file from disk at runtime that its deployed
// function does not carry.
//
// Next's tracer cannot follow readFileSync(join(process.cwd(), ...)), so
// such a file reaches a function only through outputFileTracingIncludes in
// next.config.ts. When it does not, the module that reads it throws as it
// loads, in production only: the page still renders, because a page's
// server actions are loaded on the first POST, and every action on that
// route then rejects. That is what left a retrieval prompt on "Saving…"
// (2026-11-30).
//
// Reads the build `npm run build` left, as check-client-bundle.ts does.
// For each file below: every route whose traced code contains the read
// must also trace the file.
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";

const RUNTIME_READS = [
  { needle: "fidelity-criteria.draft.md", file: "content/prompts/fidelity-criteria.draft.md" },
];

const dist = process.env.SOPHECS_DIST_DIR || ".next";
const appDir = join(dist, "server", "app");
if (!existsSync(appDir)) {
  console.error(`check-traced-files: no build at ${appDir}. Run npm run build first.`);
  process.exit(1);
}

function walk(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? walk(join(dir, entry.name)) : [join(dir, entry.name)]
  );
}

const contains = new Map();
function has(file, needle) {
  const key = `${file}\0${needle}`;
  if (!contains.has(key)) contains.set(key, existsSync(file) && readFileSync(file, "utf8").includes(needle));
  return contains.get(key);
}

const missing = [];
let readers = 0;
for (const trace of walk(appDir).filter((f) => f.endsWith(".nft.json"))) {
  const entry = trace.slice(0, -".nft.json".length);
  const traced = JSON.parse(readFileSync(trace, "utf8")).files.map((f) => resolve(dirname(trace), f));
  const code = [entry, ...traced.filter((f) => f.endsWith(".js") && !f.includes("node_modules"))];
  for (const { needle, file } of RUNTIME_READS) {
    if (!code.some((f) => has(f, needle))) continue;
    readers += 1;
    if (!traced.includes(resolve(file))) missing.push(`${trace.slice(appDir.length)} reads ${file} and does not carry it`);
  }
}

if (missing.length > 0) {
  console.error("check-traced-files: FAILED");
  for (const line of missing) console.error(`  ${line}`);
  console.error("Add the file to outputFileTracingIncludes in next.config.ts.");
  process.exit(1);
}
// A build without SIX_SCHOOLS never reads the draft file (the read is
// dropped as dead code, next.config.ts), so it has nothing to carry. Which
// kind of build this is comes from the build, as in check-client-bundle.ts.
const flagOn =
  JSON.parse(readFileSync(join(dist, "required-server-files.json"), "utf8")).config?.env?.SIX_SCHOOLS === "1";
if (readers === 0 && flagOn) {
  // The read has moved or been renamed: a check that finds nothing to
  // check would pass for ever.
  console.error(`check-traced-files: FAILED. No route reads ${RUNTIME_READS.map((r) => basename(r.file)).join(", ")}; update RUNTIME_READS.`);
  process.exit(1);
}
console.log(`check-traced-files: ok (${readers} route${readers === 1 ? "" : "s"} read a runtime file, each carries it)`);
