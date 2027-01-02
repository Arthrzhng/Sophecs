// The forum's questions from the site, and their sample answers.
//
//   npm run seed:forum                                   check the files; no network
//   npm run seed:forum -- --expected-project-ref <ref>   the same, and read the target
//   npm run seed:forum -- --expected-project-ref <ref> --execute
//   npm run seed:forum -- --expected-project-ref <ref> --teardown
//
// Arthur, 2026-12-20: a thread asking "What should matter most in a human
// life?" with around a hundred responses; and (2026-12-21) other threads
// with fewer, from 1 to 70. Each question and its answers are one file in
// scripts/seed/forum/, and the script seeds every file there. Each
// question is the site's
// own (no author, no school). Every answer is a sample post: is_sample, no
// author account, a school. The thread says once that it holds sample
// responses, and no answer is tagged on its own (Arthur, 2026-12-20;
// FORUM_SAMPLE_LINE, src/lib/sample.ts).
//
// Writing them to production is two of Arthur's decisions: the text is
// (e), and the write is (a), on a database migration 0032 has reached,
// which is (a) too. This script does nothing but read without --execute or
// --teardown, and neither runs unless --expected-project-ref names the
// project the credentials point at.
//
// --thread <id> limits a run to one file's thread. Every thread the run
// covers is checked before anything is written or deleted, so a clash
// with a reader's row stops the run with nothing changed.
//
// --execute is safe to run twice. Each thread and every post have fixed
// ids, and a row that is already there is left alone, so a second run
// writes nothing. It writes no genuine row and changes none.
//
// --teardown deletes these threads' sample posts and nothing else: each
// question stays, with whatever readers wrote under it. To remove the
// question as well, see supabase/rollback/0032_forum.down.sql, which drops
// the forum only while it holds nothing a reader wrote.
//
// Credentials come from the environment, NEXT_PUBLIC_SUPABASE_URL and
// SUPABASE_SERVICE_ROLE_KEY, never a flag.

import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { POST_MAX, POST_MIN, TITLE_MAX, TITLE_MIN } from "../src/lib/forum";
import { ALL_SCHOOL_IDS } from "../src/lib/school-registry.drafts";
import type { SchoolId } from "../src/lib/types";
import { Rng } from "./seed/rng";

export const SEED_DIR = join(process.cwd(), "scripts/seed/forum");

// Every school, drafts included: a sample answer may be under any of the
// six, and the pages leave out one this build does not show.
const SCHOOLS: readonly SchoolId[] = ALL_SCHOOL_IDS;

export interface ForumSeed {
  /**
   * `asked`: when the question is dated, an ISO time in 2026 before ANSWERS_END.
   * `until`: the latest its answers are dated, after `asked` and no later than ANSWERS_END.
   */
  thread: { id: string; title: string; body: string; asked: string; until: string };
  posts: { school: SchoolId; body: string }[];
}

/** The post ids: fixed, so a second run finds what the first wrote. */
export function seedPostId(threadId: string, index: number): string {
  return `${threadId}-${String(index + 1).padStart(3, "0")}`;
}

// Arthur, 2026-12-24: the questions are dated across the year, not all on
// the day they were written, and no longer say "Asked by Sophecs". Each
// file names when its question is dated (`asked`) and the latest its
// answers run to (`until`), never past ANSWERS_END, the day they were
// written. The list dates a question by its latest answer, so `until` is
// what places it in the list (review of #132, 1).
//
// Arthur, 2027-01-02: "make sure the dates of the responses are mostly
// spread out. Obviously some can be on the same day, but make sure it's
// more spread out throughout the year ... so basically everything seems a
// little more arbitrary." So a question draws a short burst of answers
// in its first days and the rest thin out over the months to `until`,
// at uneven gaps of a few minutes at least, in the file's order.
export const ASKED_FROM = "2026-01-01T00:00:00Z";
export const ANSWERS_END = "2026-12-21T18:00:00Z";
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
/** The widest gap pushed between two answers drawn close together. */
const GAP_MAX = 53 * MINUTE;

/**
 * When the question and each answer are dated, seeded by the thread id, so
 * a second run, and the production update that moved the first run's rows,
 * agree with this one. That holds while the file's answers and `until`
 * are unchanged: adding or removing an answer re-dates every answer, as
 * the room kept for gaps depends on the count; rows already seeded keep theirs.
 */
export function seedDates(seed: ForumSeed): { asked: string; posts: string[] } {
  const start = Date.parse(seed.thread.asked);
  const end = Math.min(Date.parse(seed.thread.until), Date.parse(ANSWERS_END));
  const rng = new Rng(`forum-dates-2/${seed.thread.id}`);
  // Room kept at the end for the gaps, so the last answer stays before `until`.
  const span = Math.max(0, end - start - seed.posts.length * GAP_MAX);
  const burst = Math.min(span / 8, 3 * DAY);
  const offsets = seed.posts
    .map(() => (rng.chance(0.2) ? rng.exponential(burst) : span * rng.next() ** 1.2))
    .map((o) => Math.min(Math.floor(o), span))
    .sort((a, b) => a - b);
  // A few minutes after the question at least and apart from each other,
  // by an uneven gap, so the file's order is the page's order.
  let last = 0;
  const posts = offsets.map((o) => {
    last = Math.max(o, last + rng.int(4 * MINUTE, GAP_MAX));
    return new Date(start + last).toISOString();
  });
  return { asked: new Date(start).toISOString(), posts };
}

/** Every reason the file cannot be written, or none. */
export function seedProblems(seed: ForumSeed): string[] {
  const problems: string[] = [];
  const t = seed.thread;
  if (!/^[a-z0-9-]{6,32}$/.test(t.id)) problems.push(`thread id ${t.id} is not 6 to 32 of a-z, 0-9 and -`);
  if (t.title.length < TITLE_MIN || t.title.length > TITLE_MAX) problems.push("thread title is out of bounds");
  const asked = Date.parse(t.asked);
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(t.asked ?? "") || Number.isNaN(asked)) problems.push("thread asked is not an ISO time");
  else if (asked < Date.parse(ASKED_FROM) || asked >= Date.parse(ANSWERS_END)) problems.push("thread asked is not in 2026 before the answers end");
  else {
    const until = Date.parse(t.until);
    if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(t.until ?? "") || Number.isNaN(until)) problems.push("thread until is not an ISO time");
    else if (until <= asked || until > Date.parse(ANSWERS_END)) problems.push("thread until is not after asked and by the answers end");
    else if (seedDates(seed).posts.some((d) => Date.parse(d) > until)) problems.push("answers run past until");
  }
  seed.posts.forEach((p, i) => {
    const where = `post ${i + 1}`;
    if (!SCHOOLS.includes(p.school)) problems.push(`${where}: unknown school ${p.school}`);
    if (p.body !== p.body.trim()) problems.push(`${where}: leading or trailing space`);
    if (p.body.length < POST_MIN || p.body.length > POST_MAX) problems.push(`${where}: ${p.body.length} characters`);
    // The forum's own rules for readers (FORUM_RULES_COPY), and the
    // house style: no links, no dashes standing in for punctuation.
    if (/https?:|www\.|@/.test(p.body)) problems.push(`${where}: a link or handle`);
    if (/[\u2013\u2014]/.test(p.body)) problems.push(`${where}: an en or em dash`);
  });
  const bodies = new Set(seed.posts.map((p) => p.body));
  if (bodies.size !== seed.posts.length) problems.push("two posts are the same");
  return problems;
}

export function readSeed(file: string): ForumSeed {
  return JSON.parse(readFileSync(file, "utf-8")) as ForumSeed;
}

/** Every file in the folder, by file name. */
export function readSeeds(dir: string = SEED_DIR): { file: string; seed: ForumSeed }[] {
  return readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .sort()
    .map((file) => ({ file, seed: readSeed(join(dir, file)) }));
}

/** What the files are wrong about together: two with one thread id, or one answer twice. */
export function seedSetProblems(seeds: ForumSeed[]): string[] {
  const problems: string[] = [];
  const ids = seeds.map((s) => s.thread.id);
  for (const id of new Set(ids)) if (ids.filter((i) => i === id).length > 1) problems.push(`thread id ${id} is in two files`);
  const bodies = seeds.flatMap((s) => s.posts.map((p) => p.body));
  if (new Set(bodies).size !== bodies.length) problems.push("one post is in two threads");
  return problems;
}

function flag(args: string[], name: string): string | null {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? (args[i + 1] ?? null) : null;
}

/** The run's threads: every file, or the one --thread names. */
export function seedsFor(args: string[], all: { file: string; seed: ForumSeed }[]) {
  if (!args.includes("--thread")) return all;
  const only = flag(args, "thread");
  if (!only || only.startsWith("--")) throw new Error("--thread needs a thread id");
  const picked = all.filter(({ seed }) => seed.thread.id === only);
  if (picked.length === 0) throw new Error(`no file has thread ${only}`);
  return picked;
}

interface Target {
  seed: ForumSeed;
  ids: string[];
  threadThere: boolean;
  /** The thread's last_post_at, when it is there. */
  lastPostAt: string | null;
  postsThere: Set<string>;
}

/**
 * What the target holds for one thread. Throws if any id this run would
 * use is a reader's: a thread with an author, or with a school (a reader's
 * whose account has gone), or a post that is not a sample.
 */
export async function readTarget(admin: SupabaseClient, seed: ForumSeed): Promise<Target> {
  const ids = seed.posts.map((_, i) => seedPostId(seed.thread.id, i));
  const t = await admin.from("forum_threads").select("id, author_id, school, last_post_at").eq("id", seed.thread.id).maybeSingle();
  if (t.error) throw new Error(`${seed.thread.id}: ${t.error.message}`);
  const p = await admin.from("forum_posts").select("id, is_sample").in("id", ids);
  if (p.error) throw new Error(`${seed.thread.id}: ${p.error.message}`);
  const thread = t.data as { author_id: string | null; school: string | null; last_post_at: string } | null;
  const posts = (p.data ?? []) as { id: string; is_sample: boolean }[];
  const notOurs = [
    ...(thread && (thread.author_id !== null || thread.school !== null) ? [seed.thread.id] : []),
    ...posts.filter((r) => !r.is_sample).map((r) => r.id),
  ];
  if (notOurs.length > 0) throw new Error(`ids this script uses belong to readers' rows: ${notOurs.join(", ")}`);
  return { seed, ids, threadThere: Boolean(thread), lastPostAt: thread?.last_post_at ?? null, postsThere: new Set(posts.map((r) => r.id)) };
}

/** Writes what is absent, or deletes the sample posts. Returns the rows changed. */
export async function applyTarget(admin: SupabaseClient, target: Target, mode: "execute" | "teardown"): Promise<number> {
  const { seed, ids, threadThere, lastPostAt, postsThere } = target;
  if (mode === "teardown") {
    const { error, count } = await admin
      .from("forum_posts")
      .delete({ count: "exact" })
      .eq("thread_id", seed.thread.id)
      .eq("is_sample", true);
    if (error) throw new Error(error.message);
    console.log(`${seed.thread.id}: deleted ${count ?? 0} sample posts. The question stays.`);
    return count ?? 0;
  }
  const dates = seedDates(seed);
  if (!threadThere) {
    const { error } = await admin.from("forum_threads").insert({
      id: seed.thread.id,
      author_id: null,
      school: null,
      title: seed.thread.title,
      body: seed.thread.body,
      screen_result: "ok",
      created_at: dates.asked,
      last_post_at: dates.asked,
    });
    if (error) throw new Error(`thread: ${error.message}`);
  }
  // Dated by seedDates, in the file's order, so the page shows them in that order.
  const rows = seed.posts
    .map((p, i) => ({
      id: ids[i],
      thread_id: seed.thread.id,
      author_id: null,
      school: p.school,
      body: p.body,
      screen_result: "ok",
      is_sample: true,
      created_at: dates.posts[i],
    }))
    .filter((r) => !postsThere.has(r.id));
  if (rows.length > 0) {
    const { error } = await admin.from("forum_posts").insert(rows);
    if (error) throw new Error(`posts: ${error.message}`);
    // So the thread sits in the list by its latest answer; a failure here
    // would leave it out of place with nothing said (review pass 2). Never
    // earlier than it is: a reader may have answered since.
    const latest = rows[rows.length - 1].created_at;
    if (!lastPostAt || Date.parse(latest) > Date.parse(lastPostAt)) {
      const { error: moved } = await admin.from("forum_threads").update({ last_post_at: latest }).eq("id", seed.thread.id);
      if (moved) throw new Error(`thread date: ${moved.message}`);
    }
  }
  console.log(`${seed.thread.id}: wrote ${threadThere ? 0 : 1} thread and ${rows.length} sample posts.`);
  return (threadThere ? 0 : 1) + rows.length;
}

async function run(args: string[]) {
  const all = readSeeds();
  const seeds = seedsFor(args, all);
  const problems = [...seedSetProblems(all.map((s) => s.seed))];
  for (const { file, seed } of seeds) {
    const counts = SCHOOLS.map((s) => `${s} ${seed.posts.filter((p) => p.school === s).length}`).join(", ");
    console.log(`${file}, "${seed.thread.title}": ${seed.posts.length} sample posts (${counts}).`);
    problems.push(...seedProblems(seed).map((p) => `${file}: ${p}`));
  }
  if (problems.length > 0) {
    console.error(problems.join("\n"));
    process.exit(1);
  }

  const execute = args.includes("--execute");
  const teardown = args.includes("--teardown");
  if (execute && teardown) throw new Error("--execute and --teardown together");
  const ref = flag(args, "expected-project-ref");
  if (!ref) {
    if (execute || teardown) throw new Error("--expected-project-ref is required to write");
    console.log("Files checked. Nothing read or written: no --expected-project-ref.");
    return;
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
  const actual = /^https:\/\/([a-z]{20})\.supabase\.co\/?$/.exec(url)?.[1];
  if (!actual || !key) throw new Error("NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set");
  if (actual !== ref) throw new Error(`--expected-project-ref ${ref} is not the project the credentials point at`);
  const admin = createClient(url, key, { auth: { persistSession: false } });

  const { error: tableError } = await admin.from("forum_threads").select("id", { head: true, count: "exact" });
  if (tableError) throw new Error(`the forum tables cannot be read (is migration 0032 applied?): ${tableError.message}`);

  // Every thread checked first, then every write.
  const targets: Target[] = [];
  for (const { seed } of seeds) targets.push(await readTarget(admin, seed));
  for (const t of targets) {
    console.log(`Target ${ref}, ${t.seed.thread.id}: thread ${t.threadThere ? "present" : "absent"}, ${t.postsThere.size} of ${t.ids.length} sample posts present.`);
  }
  if (!execute && !teardown) {
    console.log("Read only. --execute writes what is absent.");
    return;
  }
  for (const t of targets) await applyTarget(admin, t, execute ? "execute" : "teardown");
}

if (process.argv[1]?.endsWith("seed-forum.ts")) {
  run(process.argv.slice(2)).catch((err) => {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  });
}
