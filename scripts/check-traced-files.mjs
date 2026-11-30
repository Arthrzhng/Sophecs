// Fails when a route's server actions cannot load from the files its
// deployed function carries.
//
// Next's tracer cannot follow readFileSync(join(process.cwd(), ...)), so a
// file read that way reaches a function only through
// outputFileTracingIncludes in next.config.ts. When it does not, the module
// that reads it throws as it loads, in production only: the page still
// renders, because a page's server actions are loaded on the first POST,
// and every action on that route then rejects. That is what left a
// retrieval prompt on "Saving…" (2026-11-30): the actions of
// /debate/[slug] import, through sample-reply.ts, two modules that read a
// prompt file as they load, and the function carried neither file.
//
// No list of files to look for: a list is what the first version of this
// check had, and it passed a build that still crashed on the second file.
// Instead, for each route with server actions, this copies exactly the
// files the route's trace (.nft.json) lists into an empty directory, as
// Vercel does, and loads the route's action modules there. A module that
// throws as it loads fails the check, whatever it was looking for.
//
// Reads the build `npm run build` left, as check-client-bundle.ts does.
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";

const repo = process.cwd();
const dist = process.env.SOPHECS_DIST_DIR || ".next";
const manifestPath = join(repo, dist, "server", "server-reference-manifest.json");
if (!existsSync(manifestPath)) {
  console.error(`check-traced-files: no build at ${dist}. Run npm run build first.`);
  process.exit(1);
}

// route entry ("app/debate/[slug]/page") -> the ids of its action modules
const routes = new Map();
for (const action of Object.values(JSON.parse(readFileSync(manifestPath, "utf8")).node ?? {})) {
  for (const [worker, info] of Object.entries(action.workers ?? {})) {
    if (!routes.has(worker)) routes.set(worker, new Set());
    routes.get(worker).add(String(info.moduleId));
  }
}
if (routes.size === 0) {
  // The app has server actions; a build that lists none means the
  // manifest has changed shape, and a check with nothing to check would
  // pass for ever.
  console.error("check-traced-files: FAILED. The build lists no server actions; the manifest's shape has changed.");
  process.exit(1);
}

// Run inside the copy. The route's entry ends by loading the page; the
// probe rewrites that one statement to load an action module instead,
// through the same chunk loader, so what loads is what a POST loads.
const PROBE = `
const fs = require("fs");
const [entry, id] = process.argv.slice(1);
const src = fs.readFileSync(entry, "utf8");
const re = /var c=b\\.X\\(0,\\[([0-9,]+)\\],\\(\\)=>b\\(b\\.s=\\d+\\)\\);module\\.exports=c/;
const m = re.exec(src);
if (!m) { console.log("HARNESS"); process.exit(0); }
const out = entry.replace(/\\.js$/, ".probe.js");
fs.writeFileSync(out, src.replace(re, "module.exports=()=>b.X(0,[" + m[1] + "],()=>b(" + id + "))"));
try { require(out)(); console.log("LOADS"); }
catch (e) { console.log("THROWS " + (e.code || "") + " " + String(e.message).split(process.cwd() + "/").join("")); }
`;

const scratch = mkdtempSync(join(tmpdir(), "sophecs-traced-"));
const failures = [];
let probed = 0;
try {
  for (const [worker, ids] of [...routes].sort()) {
    const entry = join(dist, "server", `${worker}.js`);
    const trace = join(repo, `${entry}.nft.json`);
    if (!existsSync(trace)) {
      failures.push(`${worker}: no trace file`);
      continue;
    }
    const root = join(scratch, worker.replace(/[^a-z0-9]/gi, "_"));
    mkdirSync(root, { recursive: true });
    const traced = JSON.parse(readFileSync(trace, "utf8")).files.map((f) => relative(repo, resolve(dirname(trace), f)));
    for (const file of [...traced, entry]) {
      // Dependencies are not what this checks, and copying them is slow.
      if (file.startsWith("node_modules") || file.startsWith("..")) continue;
      const from = join(repo, file);
      if (!statSync(from).isFile()) continue;
      const to = join(root, file);
      mkdirSync(dirname(to), { recursive: true });
      copyFileSync(from, to);
    }
    symlinkSync(join(repo, "node_modules"), join(root, "node_modules"));
    for (const id of ids) {
      const run = spawnSync(process.execPath, ["-e", PROBE, `./${entry}`, id], {
        cwd: root,
        env: { ...process.env, NODE_ENV: "production" },
        encoding: "utf8",
      });
      const last = (run.stdout || run.stderr || "").trim().split("\n").pop() ?? "";
      probed += 1;
      if (last === "LOADS") continue;
      failures.push(
        last === "HARNESS"
          ? `${worker}: the entry file no longer ends the way this check expects; update PROBE in scripts/check-traced-files.mjs`
          : `${worker}: its server actions do not load from the files it carries: ${last || "no output"}`
      );
    }
  }
} finally {
  rmSync(scratch, { recursive: true, force: true });
}

if (failures.length > 0) {
  console.error("check-traced-files: FAILED");
  for (const line of failures) console.error(`  ${line}`);
  console.error("A file read from disk at runtime belongs in outputFileTracingIncludes in next.config.ts.");
  process.exit(1);
}
console.log(`check-traced-files: ok (the server actions of ${routes.size} routes load from the files each carries; ${probed} modules)`);
