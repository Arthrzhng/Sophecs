// The forum: its rules (src/lib/forum.ts) and who sees and may write what
// (src/lib/forum-data.ts), against an in-memory stand-in for the tables
// migration 0032 creates. scripts/test-0032-forum.sh checks the tables
// themselves on a real Postgres.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Row = Record<string, unknown>;
let db: Record<string, Row[]>;

// Enough of the supabase-js query builder for forum-data: select (with a
// head count), eq, in, is, gte, order, limit, maybeSingle, insert (a row or
// rows), update, delete (with a count).
function table(name: string) {
  const filters: ((r: Row) => boolean)[] = [];
  let mode: "select" | "update" | "insert" | "delete" = "select";
  let head = false;
  let returning = false;
  let patch: Row = {};
  let limit = Infinity;
  const orders: [string, boolean][] = [];
  const rows = () => (db[name] ??= []);
  const matching = () => rows().filter((r) => filters.every((f) => f(r)));
  const run = () => {
    if (mode === "delete") {
      const hit = new Set(matching());
      db[name] = rows().filter((r) => !hit.has(r));
      return { count: hit.size, data: null, error: null };
    }
    if (mode === "update") {
      const hit = matching();
      for (const r of hit) Object.assign(r, patch);
      return { data: returning ? hit.map((r) => ({ id: r.id })) : null, error: null };
    }
    let out = [...matching()];
    for (const [col, asc] of [...orders].reverse()) {
      out.sort((a, b) => (String(a[col]) < String(b[col]) ? -1 : String(a[col]) > String(b[col]) ? 1 : 0) * (asc ? 1 : -1));
    }
    out = out.slice(0, limit);
    return head ? { count: out.length, data: null, error: null } : { data: out, error: null };
  };
  const q = {
    select(_cols: string, opts?: { head?: boolean }) {
      if (mode === "update") returning = true;
      head = Boolean(opts?.head);
      return q;
    },
    eq(col: string, v: unknown) {
      filters.push((r) => r[col] === v);
      return q;
    },
    in(col: string, vs: unknown[]) {
      filters.push((r) => vs.includes(r[col]));
      return q;
    },
    is(col: string, v: unknown) {
      filters.push((r) => (r[col] ?? null) === v);
      return q;
    },
    gte(col: string, v: string) {
      filters.push((r) => String(r[col]) >= v);
      return q;
    },
    lt(col: string, v: string) {
      filters.push((r) => String(r[col]) < v);
      return q;
    },
    order(col: string, opts: { ascending: boolean }) {
      orders.push([col, opts.ascending]);
      return q;
    },
    limit(n: number) {
      limit = n;
      return q;
    },
    // Generic, as supabase-js's is, so a typed call site compiles.
    async maybeSingle<T = Row>(): Promise<{ data: T | null; error: null }> {
      const r = run() as { data: Row[] };
      return { data: (r.data[0] as T | undefined) ?? null, error: null };
    },
    update(p: Row) {
      mode = "update";
      patch = p;
      return q;
    },
    delete() {
      mode = "delete";
      return q;
    },
    async insert(rowOrRows: Row | Row[]) {
      mode = "insert";
      if (Array.isArray(rowOrRows)) {
        if (rowOrRows.some((r) => rows().some((x) => x.id === r.id))) return { error: { code: "23505", message: "duplicate key" } };
        rows().push(...rowOrRows);
        return { error: null };
      }
      const row = rowOrRows;
      if (row.id !== undefined && rows().some((x) => x.id === row.id)) return { error: { code: "23505", message: "duplicate key" } };
      const unique =
        name === "forum_reports" &&
        rows().some((r) => r.reporter_id === row.reporter_id && (r.post_id ?? r.thread_id) === (row.post_id ?? row.thread_id));
      if (unique) return { error: { code: "23505", message: "duplicate" } };
      rows().push({ created_at: new Date().toISOString(), resolved_at: null, ...row });
      return { error: null };
    },
    then(resolve: (v: unknown) => void, reject: (e: unknown) => void) {
      try {
        resolve(run());
      } catch (e) {
        reject(e);
      }
    },
  };
  return q;
}
// forum_write (migration 0032): the day's count and the insert in one step.
// scripts/test-0032-forum.sh checks the real one, a burst of calls included.
const rpcCalls: Row[] = [];
async function rpc(name: string, args: Row) {
  rpcCalls.push({ name, ...args });
  if (name !== "forum_write") return { data: null, error: { message: `no ${name}` } };
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const mine = (t: string) => (db[t] ?? []).filter((r) => r.author_id === args.p_author && String(r.created_at) > since).length;
  if (mine("forum_threads") + mine("forum_posts") >= (args.p_limit as number)) return { data: "limit", error: null };
  const row =
    args.p_kind === "thread"
      ? { id: args.p_id, author_id: args.p_author, school: args.p_school, title: args.p_title, body: args.p_body, screen_result: "pending", last_post_at: new Date().toISOString() }
      : { id: args.p_id, thread_id: args.p_thread_id, author_id: args.p_author, school: args.p_school, body: args.p_body, screen_result: "pending", is_sample: false };
  const now = new Date().toISOString();
  (db[args.p_kind === "thread" ? "forum_threads" : "forum_posts"] ??= []).push({ created_at: now, screen_started_at: now, ...row });
  return { data: "ok", error: null };
}
const fake = { from: table, rpc };

vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => fake, isAdminConfigured: () => true }));
let overBudget = false;
vi.mock("@/lib/budget", () => ({ isBudgetExceeded: async () => overBudget }));
const screenAndLog = vi.fn();
vi.mock("@/lib/screen", () => ({
  SCREEN_DAILY_CAP: 8,
  ScreenError: class extends Error {},
  screenAndLog: (...args: unknown[]) => screenAndLog(...args),
}));

import {
  POST_MAX,
  POST_MIN,
  REPORTS_TO_HIDE,
  TITLE_MAX,
  TITLE_MIN,
  WRITES_PER_DAY,
  answerCount,
  checkPost,
  checkTitle,
  forumDate,
  visibleTo,
} from "@/lib/forum";
import { SCREEN_CLAIM_MS, createPost, createThread, getThread, listThreads, report, rescreenOwnPending } from "@/lib/forum-data";
import { SCREEN_DAILY_CAP } from "@/lib/screen";

const ago = (ms: number) => new Date(Date.now() - ms).toISOString();

beforeEach(() => {
  db = {
    profiles: [
      { id: "u1", school: "stoicism" },
      { id: "u2", school: "utilitarianism" },
      { id: "u3", school: "virtue-ethics" },
      { id: "u4", school: "virtue-ethics" },
      { id: "u5", school: null },
    ],
    forum_threads: [
      { id: "t1", author_id: null, school: null, title: "What should matter most in a human life?", body: "", screen_result: "ok", created_at: ago(9e6), last_post_at: ago(9e6) },
    ],
    forum_posts: [],
    forum_reports: [],
    ai_calls: [],
  };
  overBudget = false;
  screenAndLog.mockReset();
  screenAndLog.mockResolvedValue({ result: "ok", reason: "", latencyMs: 1, costUsd: 0.0006 });
  rpcCalls.length = 0;
  vi.stubEnv("KILL_SWITCH_SCREEN", "false");
  vi.stubEnv("KILL_SWITCH_JUDGE", "false");
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const longEnough = "Living well with others, before anything that can be counted.";

describe("the forum's rules", () => {
  it("holds a title and a post to the database's bounds", () => {
    expect(checkTitle("x".repeat(TITLE_MIN - 1))).toBe("too_short");
    expect(checkTitle(`  ${"x".repeat(TITLE_MIN)}  `)).toBeNull();
    expect(checkTitle("x".repeat(TITLE_MAX + 1))).toBe("too_long");
    expect(checkPost("x".repeat(POST_MIN - 1))).toBe("too_short");
    expect(checkPost("x".repeat(POST_MAX))).toBeNull();
    expect(checkPost("x".repeat(POST_MAX + 1))).toBe("too_long");
  });

  it("matches migration 0032's checks", async () => {
    const { readFileSync } = await import("node:fs");
    const sql = readFileSync("supabase/migrations/0032_forum.sql", "utf-8");
    expect(sql).toContain(`char_length(title) between ${TITLE_MIN} and ${TITLE_MAX}`);
    expect(sql).toContain(`char_length(body) between ${POST_MIN} and ${POST_MAX}`);
  });

  it("caps a reader's writes at the screen's own daily cap", () => {
    expect(WRITES_PER_DAY).toBe(SCREEN_DAILY_CAP);
  });

  it("shows others only what passed, and an author their own", () => {
    for (const state of ["pending", "flagged", "removed"]) {
      expect(visibleTo({ screen_result: state, author_id: "u1" }, "u2")).toBe(false);
      expect(visibleTo({ screen_result: state, author_id: "u1" }, null)).toBe(false);
      expect(visibleTo({ screen_result: state, author_id: "u1" }, "u1")).toBe(true);
    }
    expect(visibleTo({ screen_result: "ok", author_id: null }, null)).toBe(true);
    // A site question has no author: null never matches a signed-out reader.
    expect(visibleTo({ screen_result: "pending", author_id: null }, null)).toBe(false);
  });

  it("writes dates and counts plainly", () => {
    const now = new Date("2026-12-20T12:00:00Z");
    expect(forumDate("2026-12-18T23:00:00Z", now)).toBe("18 Dec");
    expect(forumDate("2025-12-18T23:00:00Z", now)).toBe("18 Dec 2025");
    expect(answerCount(1)).toBe("1 answer");
    expect(answerCount(0)).toBe("0 answers");
  });
});

describe("posting", () => {
  it("screens a post and shows it to everyone once it passes", async () => {
    const result = await createPost(fake as never, "u1", { threadId: "t1", body: longEnough });
    expect(result).toMatchObject({ ok: true, state: "ok" });
    expect(screenAndLog).toHaveBeenCalledWith({ quotedClaim: db.forum_threads[0].title, body: longEnough, userId: "u1" }, expect.anything());
    const seen = await getThread(fake as never, "t1", null);
    expect(seen?.posts.map((p) => p.body)).toEqual([longEnough]);
    expect(seen?.posts[0]).toMatchObject({ school: "stoicism", isOwn: false, isSample: false });
  });

  it("writes the row before the screen, so a failed screen keeps it, shown to its author alone", async () => {
    screenAndLog.mockRejectedValue(new Error("down"));
    const result = await createPost(fake as never, "u1", { threadId: "t1", body: longEnough });
    expect(result).toMatchObject({ ok: true, state: "pending" });
    expect((await getThread(fake as never, "t1", "u2"))?.posts).toEqual([]);
    expect((await getThread(fake as never, "t1", "u1"))?.posts[0]).toMatchObject({ isOwn: true, state: "pending" });
  });

  it("writes through forum_write, passing the day's limit from the rules", async () => {
    await createPost(fake as never, "u1", { threadId: "t1", body: longEnough });
    expect(rpcCalls).toEqual([expect.objectContaining({ name: "forum_write", p_kind: "post", p_author: "u1", p_school: "stoicism", p_thread_id: "t1", p_limit: WRITES_PER_DAY })]);
  });

  it.each([
    ["the screen's kill switch", () => vi.stubEnv("KILL_SWITCH_SCREEN", "true")],
    ["the switch that stops all AI", () => vi.stubEnv("KILL_SWITCH_JUDGE", "true")],
    ["the budget", () => void (overBudget = true)],
    [
      "the screen's daily cap",
      () =>
        void (db.ai_calls = Array.from({ length: SCREEN_DAILY_CAP }, (_, i) => ({ id: `c${i}`, user_id: "u1", kind: "screen", created_at: ago(1000) }))),
    ],
  ])("leaves a post pending, and makes no call, past %s", async (_name, setup) => {
    setup();
    const result = await createPost(fake as never, "u1", { threadId: "t1", body: longEnough });
    expect(result).toMatchObject({ ok: true, state: "pending" });
    expect(screenAndLog).not.toHaveBeenCalled();
  });

  it("holds a post the screen flags, and tells only its author", async () => {
    screenAndLog.mockResolvedValue({ result: "personal_info", reason: "names a school", latencyMs: 1, costUsd: 0 });
    const result = await createPost(fake as never, "u1", { threadId: "t1", body: longEnough });
    expect(result).toMatchObject({ ok: true, state: "flagged" });
    expect(db.forum_posts[0].screen_reason).toBe("personal_info: names a school");
    expect((await getThread(fake as never, "t1", "u2"))?.posts).toEqual([]);
  });

  it("refuses a reader with no school, and one past the day's writes", async () => {
    expect(await createPost(fake as never, "u5", { threadId: "t1", body: longEnough })).toMatchObject({ ok: false });
    db.forum_posts = Array.from({ length: WRITES_PER_DAY }, (_, i) => ({ id: `p${i}`, thread_id: "t1", author_id: "u1", created_at: ago(1000), screen_result: "ok" }));
    const result = await createPost(fake as never, "u1", { threadId: "t1", body: longEnough });
    expect(result).toEqual({ ok: false, message: expect.stringContaining("tomorrow") });
    expect(screenAndLog).not.toHaveBeenCalled();
  });

  it("refuses an answer to a thread others cannot see", async () => {
    db.forum_threads.push({ id: "t2", author_id: "u2", school: "utilitarianism", title: "A question still held", body: "", screen_result: "flagged" });
    expect(await createPost(fake as never, "u1", { threadId: "t2", body: longEnough })).toEqual({ ok: false, message: "That thread isn't open." });
    expect(await createPost(fake as never, "u1", { threadId: "nope", body: longEnough })).toMatchObject({ ok: false });
  });

  it("screens a new question against itself, and lists it once it passes", async () => {
    const result = await createThread(fake as never, "u2", { title: "Is a long life a better one?", body: "" });
    expect(result).toMatchObject({ ok: true, state: "ok" });
    expect(screenAndLog).toHaveBeenCalledWith({ quotedClaim: "Is a long life a better one?", body: "Is a long life a better one?", userId: "u2" }, expect.anything());
    expect((await listThreads(fake as never)).map((t) => t.title)).toContain("Is a long life a better one?");
  });

  it("screens the reader's own waiting posts again when they open the thread", async () => {
    vi.stubEnv("KILL_SWITCH_SCREEN", "true");
    await createPost(fake as never, "u1", { threadId: "t1", body: longEnough });
    vi.stubEnv("KILL_SWITCH_SCREEN", "false");
    // Not yet: a post this new may still be being screened by its own request.
    expect(await rescreenOwnPending(fake as never, "t1", "u1")).toBe(0);
    expect(screenAndLog).not.toHaveBeenCalled();
    db.forum_posts[0].screen_started_at = ago(SCREEN_CLAIM_MS + 1000);
    expect(await rescreenOwnPending(fake as never, "t1", "u2")).toBe(0);
    expect(await rescreenOwnPending(fake as never, "t1", "u1")).toBe(1);
    expect(db.forum_posts[0].screen_result).toBe("ok");
    // Short and not retried: it runs while the page is drawn.
    expect(screenAndLog.mock.calls[0][1]).toEqual({ timeout: 10_000, maxRetries: 0 });
  });

  it("pays for one re-screen when two page loads come at once", async () => {
    vi.stubEnv("KILL_SWITCH_SCREEN", "true");
    await createPost(fake as never, "u1", { threadId: "t1", body: longEnough });
    vi.stubEnv("KILL_SWITCH_SCREEN", "false");
    db.forum_posts[0].screen_started_at = ago(SCREEN_CLAIM_MS + 1000);
    // The screen is slow, so the second load starts while the first waits.
    screenAndLog.mockImplementation(() => new Promise((r) => setTimeout(() => r({ result: "ok", reason: "", latencyMs: 1, costUsd: 0 }), 20)));
    await Promise.all([rescreenOwnPending(fake as never, "t1", "u1"), rescreenOwnPending(fake as never, "t1", "u1")]);
    expect(screenAndLog).toHaveBeenCalledTimes(1);
    expect(db.forum_posts[0].screen_result).toBe("ok");
  });

  it("bounds a new post's first screen, so a re-screen's claim always outlasts it", async () => {
    await createPost(fake as never, "u1", { threadId: "t1", body: longEnough });
    expect(screenAndLog.mock.calls[0][1]).toEqual({ timeout: 30_000, maxRetries: 1 });
    // Two tries of 30 s each, with room to spare, inside the claim.
    expect(2 * 30_000 * 2).toBeLessThan(SCREEN_CLAIM_MS);
  });
});

describe("what a page shows", () => {
  it("leaves out a post under a school this build does not show, except to its author", async () => {
    db.forum_posts.push(
      { id: "s1", thread_id: "t1", author_id: null, school: "ubuntu", body: longEnough, screen_result: "ok", is_sample: true, created_at: ago(5000) },
      { id: "s2", thread_id: "t1", author_id: null, school: "stoicism", body: longEnough, screen_result: "ok", is_sample: true, created_at: ago(4000) }
    );
    const seen = await getThread(fake as never, "t1", null);
    expect(seen?.posts.map((p) => p.id)).toEqual(["s2"]);
    expect(seen?.posts[0].isSample).toBe(true);
    expect((await listThreads(fake as never))[0].answers).toBe(1);
  });

  it("shows every shown school's post on a SIX_SCHOOLS build", async () => {
    vi.stubEnv("SIX_SCHOOLS", "1");
    vi.resetModules();
    const fresh = await import("@/lib/forum-data");
    db.forum_posts.push({ id: "s1", thread_id: "t1", author_id: null, school: "ubuntu", body: longEnough, screen_result: "ok", is_sample: true, created_at: ago(5000) });
    expect((await fresh.getThread(fake as never, "t1", null))?.posts.map((p) => p.school)).toEqual(["ubuntu"]);
  });
});

describe("reports", () => {
  beforeEach(() => {
    db.forum_posts.push({ id: "p1", thread_id: "t1", author_id: "u1", school: "stoicism", body: longEnough, screen_result: "ok", is_sample: false, created_at: ago(5000) });
  });

  it(`takes a post down at ${REPORTS_TO_HIDE} readers, and counts each reader once`, async () => {
    expect(await report(fake as never, "u2", { kind: "post", id: "p1", reason: "spam" })).toEqual({ ok: true });
    expect(await report(fake as never, "u2", { kind: "post", id: "p1", reason: "other" })).toEqual({ ok: true });
    expect(await report(fake as never, "u3", { kind: "post", id: "p1", reason: "spam" })).toEqual({ ok: true });
    expect(db.forum_posts[0].screen_result).toBe("ok");
    expect(await report(fake as never, "u4", { kind: "post", id: "p1", reason: "harassment" })).toEqual({ ok: true });
    expect(db.forum_posts[0].screen_result).toBe("removed");
    expect((await getThread(fake as never, "t1", "u2"))?.posts).toEqual([]);
    expect((await getThread(fake as never, "t1", "u1"))?.posts[0].state).toBe("removed");
  });

  it("refuses a report on the site's question, on an answer in a thread the reporter cannot see, and under a school this build does not show", async () => {
    expect(await report(fake as never, "u2", { kind: "thread", id: "t1", reason: "spam" })).toMatchObject({ ok: false });
    db.forum_threads.push({ id: "t3", author_id: "u3", school: "virtue-ethics", title: "A held question", body: "", screen_result: "flagged" });
    db.forum_posts.push({ id: "p3", thread_id: "t3", author_id: "u3", school: "virtue-ethics", body: longEnough, screen_result: "ok", is_sample: false, created_at: ago(5000) });
    expect(await report(fake as never, "u2", { kind: "post", id: "p3", reason: "spam" })).toMatchObject({ ok: false });
    db.forum_posts.push({ id: "p4", thread_id: "t1", author_id: null, school: "ubuntu", body: longEnough, screen_result: "ok", is_sample: true, created_at: ago(5000) });
    expect(await report(fake as never, "u2", { kind: "post", id: "p4", reason: "spam" })).toMatchObject({ ok: false });
    expect(db.forum_reports).toEqual([]);
  });

  it("marks the site's question as the site's, and a reader's as never the site's", async () => {
    db.forum_threads.push({ id: "t4", author_id: null, school: "ubuntu", title: "A reader's question, asker gone", body: "", screen_result: "ok", created_at: ago(5000), last_post_at: ago(5000) });
    const list = await listThreads(fake as never);
    expect(list.find((t) => t.id === "t1")).toMatchObject({ bySite: true, school: null });
    // Ubuntu is not shown on this build: no school named, and not the site's.
    expect(list.find((t) => t.id === "t4")).toMatchObject({ bySite: false, school: null });
    expect(await getThread(fake as never, "t4", null)).toMatchObject({ bySite: false });
  });

  it("refuses a report on your own post, or on one that is not shown", async () => {
    expect(await report(fake as never, "u1", { kind: "post", id: "p1", reason: "spam" })).toMatchObject({ ok: false });
    db.forum_posts[0].screen_result = "pending";
    expect(await report(fake as never, "u2", { kind: "post", id: "p1", reason: "spam" })).toMatchObject({ ok: false });
  });
});

describe("the forum seed (scripts/seed-forum.ts)", () => {
  it("is a hundred-odd sample answers, every school answering, each one writable", async () => {
    const { readSeeds, seedProblems, seedPostId } = await import("../scripts/seed-forum");
    const seed = readSeeds().find((s) => s.file === "what-matters-most.json")!.seed;
    expect(seed.thread.title).toBe("What should matter most in a human life?");
    expect(seed.posts.length).toBeGreaterThanOrEqual(90);
    // Arthur, 2027-01-02: not exactly 100, and no count a round number.
    expect(seed.posts.length % 10).not.toBe(0);
    expect(seed.posts.length).toBeLessThanOrEqual(110);
    expect(seedProblems(seed)).toEqual([]);
    for (const school of ["stoicism", "utilitarianism", "virtue-ethics", "confucian", "ubuntu", "buddhist"]) {
      expect(seed.posts.filter((p) => p.school === school).length).toBeGreaterThanOrEqual(15);
    }
    expect(seedPostId(seed.thread.id, 0)).toBe("whatmatters-001");
  });

  // Arthur, 2026-12-21: other threads with fewer responses, "ranging from 1
  // to 70 or smth".
  // Arthur, 2027-01-02: "don't make any of them round numbers", so the
  // largest is 67, not 70.
  it("has other threads, from one answer to sixty-odd, every file writable and none sharing an id", async () => {
    const { readSeeds, seedProblems, seedSetProblems } = await import("../scripts/seed-forum");
    const seeds = readSeeds();
    const others = seeds.filter((s) => s.file !== "what-matters-most.json").map((s) => s.seed.posts.length);
    expect(Math.min(...others)).toBe(1);
    expect(Math.max(...others)).toBe(67);
    expect(others.length).toBe(8);
    for (const { file, seed } of seeds) expect([file, seedProblems(seed)]).toEqual([file, []]);
    expect(seedSetProblems(seeds.map((s) => s.seed))).toEqual([]);
    const a = seeds[0].seed;
    expect(seedSetProblems([a, a])).toEqual([`thread id ${a.thread.id} is in two files`, "one post is in two threads"]);
  });

  // Arthur, 2026-12-24: the questions dated across the year from about its
  // start, and their answers after them.
  it("dates each question in 2026 and its answers after it, in the file's order, the same every run", async () => {
    const { readSeeds, seedDates, seedProblems, ASKED_FROM, ANSWERS_END } = await import("../scripts/seed-forum");
    const seeds = readSeeds();
    // The list dates a question by its latest answer: those spread across
    // the year too, not all in December (review of this branch, 1).
    const lastMonths = seeds.map(({ seed }) => seedDates(seed).posts.at(-1)!.slice(0, 7));
    expect(new Set(lastMonths).size).toBeGreaterThanOrEqual(6);
    for (const { seed } of seeds) {
      const d = seedDates(seed);
      expect(d).toEqual(seedDates(seed));
      expect(Date.parse(d.asked)).toBeGreaterThanOrEqual(Date.parse(ASKED_FROM));
      expect(d.posts).toHaveLength(seed.posts.length);
      let prev = Date.parse(d.asked);
      for (const p of d.posts) {
        expect(Date.parse(p)).toBeGreaterThan(prev);
        prev = Date.parse(p);
      }
      expect(prev).toBeLessThanOrEqual(Date.parse(ANSWERS_END));
      expect(prev).toBeLessThanOrEqual(Date.parse(seed.thread.until));
      // Arthur, 2027-01-02: answers spread out, some on the same day.
      if (seed.posts.length >= 20) expect(new Set(d.posts.map((p) => p.slice(0, 10))).size).toBeGreaterThan(seed.posts.length / 2);
    }
    // No count a round number (Arthur, 2027-01-02), and the 97-answer
    // question still first in the list, which sorts by latest answer.
    for (const { seed } of seeds) expect([seed.thread.id, seed.posts.length >= 10 && seed.posts.length % 5 === 0]).toEqual([seed.thread.id, false]);
    const byLatest = [...seeds].sort((a, b) => seedDates(b.seed).posts.at(-1)!.localeCompare(seedDates(a.seed).posts.at(-1)!));
    expect(byLatest[0].seed.thread.id).toBe("whatmatters");
    const one = seeds[0].seed;
    expect(seedProblems({ ...one, thread: { ...one.thread, asked: "March" } })).toContain("thread asked is not an ISO time");
    expect(seedProblems({ ...one, thread: { ...one.thread, asked: "2025-12-31T23:00:00Z" } })).toContain(
      "thread asked is not in 2026 before the answers end",
    );
    expect(seedProblems({ ...one, thread: { ...one.thread, asked: ANSWERS_END } })).toContain(
      "thread asked is not in 2026 before the answers end",
    );
    expect(seedProblems({ ...one, thread: { ...one.thread, until: one.thread.asked } })).toContain(
      "thread until is not after asked and by the answers end",
    );
    expect(seedProblems({ ...one, thread: { ...one.thread, until: undefined as never } })).toContain("thread until is not an ISO time");
    const short = { ...one.thread, asked: "2026-03-01T09:00:00Z", until: "2026-03-01T09:03:00Z" };
    expect(seedProblems({ thread: short, posts: one.posts.slice(0, 1) })).toContain("answers run past until");
    expect(seedProblems({ ...one, thread: { ...one.thread, until: "2026-12-22T00:00:00Z" } })).toContain(
      "thread until is not after asked and by the answers end",
    );
  });

  // Arthur, 2026-11-08: "Never present a sample as a person." A sample
  // answer argues; it does not claim an age, a family or a past.
  // The same check every sample reply is held to (speaksAsPerson,
  // src/lib/sample-reply-prompt.ts): no I, me, we, us, our or let's.
  // Review of #128 found eleven answers it flagged when this test checked
  // only I, me and my.
  it("never speaks as a person with a life of its own", async () => {
    const { readSeeds } = await import("../scripts/seed-forum");
    const { speaksAsPerson } = await import("@/lib/sample-reply-prompt");
    const flagged = readSeeds().flatMap(({ file, seed }) =>
      seed.posts.flatMap((p, i) => (speaksAsPerson(p.body) ? [`${file} ${i + 1}`] : [])),
    );
    expect(flagged).toEqual([]);
  });

  it("checks --thread, and leaves readers' rows alone", async () => {
    const { readSeeds, seedsFor, readTarget, applyTarget } = await import("../scripts/seed-forum");
    const all = readSeeds();
    expect(seedsFor([], all)).toHaveLength(all.length);
    expect(seedsFor(["--thread", "boredom"], all).map((s) => s.seed.thread.id)).toEqual(["boredom"]);
    // A bare --thread once meant every thread (review of this branch, 1).
    expect(() => seedsFor(["--execute", "--thread"], all)).toThrow("--thread needs a thread id");
    expect(() => seedsFor(["--thread", "--execute"], all)).toThrow("--thread needs a thread id");
    expect(() => seedsFor(["--thread", "nosuchthread"], all)).toThrow("no file has thread");

    const admin = fake as never;
    const seed = all.find((s) => s.seed.thread.id === "breaking-promises")!.seed;
    // The first run writes the thread and every answer; the second, nothing.
    expect(await applyTarget(admin, await readTarget(admin, seed), "execute")).toBe(1 + seed.posts.length);
    expect(await applyTarget(admin, await readTarget(admin, seed), "execute")).toBe(0);
    expect(db.forum_threads.filter((t) => t.id === seed.thread.id)).toHaveLength(1);
    const { seedDates } = await import("../scripts/seed-forum");
    const dates = seedDates(seed);
    const written = db.forum_threads.find((t) => t.id === seed.thread.id)!;
    expect(written.created_at).toBe(dates.asked);
    expect(written.last_post_at).toBe(dates.posts[dates.posts.length - 1]);
    expect(db.forum_posts.filter((p) => p.thread_id === seed.thread.id).map((p) => p.created_at)).toEqual(dates.posts);
    // Another thread seeded too, whose samples a teardown of the first must not reach.
    const kept = all.find((s) => s.seed.thread.id === "why-good-deeds")!.seed;
    await applyTarget(admin, await readTarget(admin, kept), "execute");
    // A reader answers there; teardown takes the samples and leaves the reader.
    db.forum_posts.push({ id: "reader1", thread_id: seed.thread.id, author_id: "u1", school: "stoicism", body: "x", is_sample: false });
    expect(await applyTarget(admin, await readTarget(admin, seed), "teardown")).toBe(seed.posts.length);
    expect(db.forum_posts.filter((p) => p.thread_id === seed.thread.id).map((p) => p.id)).toEqual(["reader1"]);
    expect(db.forum_threads.some((t) => t.id === seed.thread.id)).toBe(true);
    expect(db.forum_posts.filter((p) => p.thread_id === kept.thread.id)).toHaveLength(kept.posts.length);

    // A thread with one of these ids that has an author, or that a reader
    // wrote and then deleted their account (no author, but a school), is
    // not this script's, and nothing is written.
    const other = all.find((s) => s.seed.thread.id === "boredom")!.seed;
    db.forum_threads.push({ id: other.thread.id, author_id: "u1", school: null, title: "A reader's" });
    await expect(readTarget(admin, other)).rejects.toThrow("readers' rows: boredom");
    Object.assign(db.forum_threads.find((t) => t.id === other.thread.id)!, { author_id: null, school: "stoicism" });
    await expect(readTarget(admin, other)).rejects.toThrow("readers' rows: boredom");
    // And a reader's post under one of the sample ids.
    const third = all.find((s) => s.seed.thread.id === "forgive-unsorry")!.seed;
    db.forum_posts.push({ id: "forgive-unsorry-002", thread_id: "elsewhere", author_id: "u1", is_sample: false });
    await expect(readTarget(admin, third)).rejects.toThrow("readers' rows: forgive-unsorry-002");
  });

  it("catches what it is there to catch", async () => {
    const { seedProblems } = await import("../scripts/seed-forum");
    const ok = { school: "stoicism" as const, body: "A body long enough to post here." };
    expect(seedProblems({ thread: { id: "whatmatters", title: "A question long enough", body: "", asked: "2026-03-01T09:00:00Z", until: "2026-05-01T09:00:00Z" }, posts: [ok] })).toEqual([]);
    const problems = seedProblems({
      thread: { id: "Bad Id", title: "Short", body: "", asked: "2026-03-01T09:00:00Z", until: "2026-05-01T09:00:00Z" },
      posts: [
        { school: "cynic" as never, body: "A body long enough to post here." },
        { ...ok, body: "Too short." },
        { ...ok, body: "See https://example.com for the rest of it." },
        { ...ok, body: "A body with a dash \u2014 in the middle of it." },
        ok,
        ok,
      ],
    });
    expect(problems).toEqual([
      expect.stringContaining("thread id"),
      "thread title is out of bounds",
      "post 1: unknown school cynic",
      "post 2: 10 characters",
      "post 3: a link or handle",
      "post 4: an en or em dash",
      "two posts are the same",
    ]);
  });
});
