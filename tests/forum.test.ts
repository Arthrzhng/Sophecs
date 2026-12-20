// The forum: its rules (src/lib/forum.ts) and who sees and may write what
// (src/lib/forum-data.ts), against an in-memory stand-in for the tables
// migration 0032 creates. scripts/test-0032-forum.sh checks the tables
// themselves on a real Postgres.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Row = Record<string, unknown>;
let db: Record<string, Row[]>;

// Enough of the supabase-js query builder for forum-data: select (with a
// head count), eq, in, is, gte, order, limit, maybeSingle, insert, update.
function table(name: string) {
  const filters: ((r: Row) => boolean)[] = [];
  let mode: "select" | "update" | "insert" = "select";
  let head = false;
  let patch: Row = {};
  let limit = Infinity;
  const orders: [string, boolean][] = [];
  const rows = () => (db[name] ??= []);
  const matching = () => rows().filter((r) => filters.every((f) => f(r)));
  const run = () => {
    if (mode === "update") {
      for (const r of matching()) Object.assign(r, patch);
      return { data: null, error: null };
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
    order(col: string, opts: { ascending: boolean }) {
      orders.push([col, opts.ascending]);
      return q;
    },
    limit(n: number) {
      limit = n;
      return q;
    },
    async maybeSingle() {
      const r = run() as { data: Row[] };
      return { data: r.data[0] ?? null, error: null };
    },
    update(p: Row) {
      mode = "update";
      patch = p;
      return q;
    },
    async insert(row: Row) {
      mode = "insert";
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
const fake = { from: table, rpc: async () => ({ data: 0, error: null }) };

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
import { createPost, createThread, getThread, listThreads, report, rescreenOwnPending } from "@/lib/forum-data";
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
  vi.stubEnv("KILL_SWITCH_SCREEN", "false");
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
    expect(screenAndLog).toHaveBeenCalledWith({ quotedClaim: db.forum_threads[0].title, body: longEnough, userId: "u1" });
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

  it.each([
    ["the kill switch", () => vi.stubEnv("KILL_SWITCH_SCREEN", "true")],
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
    expect(screenAndLog).toHaveBeenCalledWith({ quotedClaim: "Is a long life a better one?", body: "Is a long life a better one?", userId: "u2" });
    expect((await listThreads(fake as never)).map((t) => t.title)).toContain("Is a long life a better one?");
  });

  it("screens the reader's own waiting posts again when they open the thread", async () => {
    vi.stubEnv("KILL_SWITCH_SCREEN", "true");
    await createPost(fake as never, "u1", { threadId: "t1", body: longEnough });
    vi.stubEnv("KILL_SWITCH_SCREEN", "false");
    expect(await rescreenOwnPending(fake as never, "t1", "u2")).toBe(0);
    expect(await rescreenOwnPending(fake as never, "t1", "u1")).toBe(1);
    expect(db.forum_posts[0].screen_result).toBe("ok");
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

  it("refuses a report on your own post, or on one that is not shown", async () => {
    expect(await report(fake as never, "u1", { kind: "post", id: "p1", reason: "spam" })).toMatchObject({ ok: false });
    db.forum_posts[0].screen_result = "pending";
    expect(await report(fake as never, "u2", { kind: "post", id: "p1", reason: "spam" })).toMatchObject({ ok: false });
  });
});

describe("the forum seed (scripts/seed-forum.ts)", () => {
  it("is a hundred-odd sample answers, every school answering, each one writable", async () => {
    const { readSeed, seedProblems, seedPostId } = await import("../scripts/seed-forum");
    const seed = readSeed();
    expect(seed.thread.title).toBe("What should matter most in a human life?");
    expect(seed.posts.length).toBeGreaterThanOrEqual(90);
    expect(seed.posts.length).toBeLessThanOrEqual(110);
    expect(seedProblems(seed)).toEqual([]);
    for (const school of ["stoicism", "utilitarianism", "virtue-ethics", "confucian", "ubuntu", "buddhist"]) {
      expect(seed.posts.filter((p) => p.school === school).length).toBeGreaterThanOrEqual(15);
    }
    expect(seedPostId(seed.thread.id, 0)).toBe("whatmatters-001");
  });

  // Arthur, 2026-11-08: "Never present a sample as a person." A sample
  // answer argues; it does not claim an age, a family or a past.
  it("never speaks as a person with a life of its own", async () => {
    const { readSeed } = await import("../scripts/seed-forum");
    for (const p of readSeed().posts) {
      expect(p.body).not.toMatch(/\b(I|I'm|I've|my|me|mine|myself)\b/);
    }
  });

  it("catches what it is there to catch", async () => {
    const { seedProblems } = await import("../scripts/seed-forum");
    const ok = { school: "stoicism" as const, body: "A body long enough to post here." };
    expect(seedProblems({ thread: { id: "whatmatters", title: "A question long enough", body: "" }, posts: [ok] })).toEqual([]);
    const problems = seedProblems({
      thread: { id: "Bad Id", title: "Short", body: "" },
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
