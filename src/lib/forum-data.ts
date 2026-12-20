import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { isAdminConfigured } from "@/lib/supabase/admin";
import { newId } from "@/lib/ids";
import { isBudgetExceeded } from "@/lib/budget";
import { screenAndLog, ScreenError, SCREEN_DAILY_CAP } from "@/lib/screen";
import { isShown } from "@/lib/school-registry";
import type { SchoolId } from "@/lib/types";
import {
  REPORTS_TO_HIDE,
  WRITES_PER_DAY,
  checkPost,
  checkThreadBody,
  checkTitle,
  postProblemCopy,
  titleProblemCopy,
  visibleTo,
  type ReportReason,
  type ScreenState,
} from "@/lib/forum";

// The forum's reads and writes. Every one goes through the admin client,
// which each function takes as its first argument (tests/client-writes.test.ts
// holds every helper that writes to that shape):
// migration 0032 leaves the forum tables unreachable with a client key, so
// this module is where who-may-see-what is decided, and the pages and
// actions only say who is asking.
//
// Order of checks on a write, as the counterpart turn route has them:
// session (the caller), a school to post under, the length limits, then
// the day's write count and the insert as pending in one step
// (forum_write, migration 0032, so a burst cannot pass the count), then
// the kill switches, the budget, the screen's daily cap, and the screen. The row is written before the model
// call, so a screen that fails costs nobody what they wrote.

/** FORUM=1 builds the forum (next.config.ts). Off everywhere else. */
export function forumEnabled(): boolean {
  return process.env.FORUM === "1";
}

/** Whether the pages can do anything: the flag, and a database to read. */
export function forumAvailable(): boolean {
  return forumEnabled() && isAdminConfigured();
}

export interface ThreadSummary {
  id: string;
  title: string;
  school: SchoolId | null;
  /** The site asked it: no author and no school. A reader's never is. */
  bySite: boolean;
  answers: number;
  lastPostAt: string;
}

export interface ForumItem {
  id: string;
  body: string;
  school: SchoolId | null;
  isSample: boolean;
  isOwn: boolean;
  state: ScreenState;
  createdAt: string;
}

export interface ThreadView extends ForumItem {
  title: string;
  bySite: boolean;
  posts: ForumItem[];
}

// A school this build does not show (a draft, on a build without
// SIX_SCHOOLS) is never named on a page: a post under one is left out for
// everyone but its author, and a reader's question asked under one shows
// no school, as "A reader" rather than as the site's (`bySite`).
function shownSchool(school: string | null): SchoolId | null {
  return school && isShown(school as SchoolId) ? (school as SchoolId) : null;
}

const LIST_LIMIT = 50;
// Answers read for one page, and for the list's counts. Supabase's REST API
// returns at most 1000 rows a request whatever is asked, so this says the
// ceiling out loud. On a thread page, past it the oldest 1000 are shown.
// On the list the 1000 are shared across every listed thread and taken in
// no order, so once the listed threads hold more than 1000 shown answers
// between them any count may be short. The first question has 100; a
// count per thread is the fix when that is near.
const POSTS_LIMIT = 1000;

export async function listThreads(admin: SupabaseClient): Promise<ThreadSummary[]> {
  const { data: threads, error } = await admin
    .from("forum_threads")
    .select("id, title, school, last_post_at")
    .eq("screen_result", "ok")
    .order("last_post_at", { ascending: false })
    .limit(LIST_LIMIT);
  if (error || !threads) {
    if (error) console.error("[forum] threads could not be read:", error.message);
    return [];
  }
  const ids = threads.map((t) => t.id as string);
  const counts = new Map<string, number>();
  if (ids.length > 0) {
    const { data: posts, error: postsError } = await admin
      .from("forum_posts")
      .select("thread_id, school")
      .in("thread_id", ids)
      .eq("screen_result", "ok")
      .limit(POSTS_LIMIT);
    if (postsError) console.error("[forum] answer counts could not be read:", postsError.message);
    for (const p of posts ?? []) {
      // Counted as the thread page shows them: a post under a school this
      // build does not show is not on the page, so not in the count.
      if (p.school && !isShown(p.school as SchoolId)) continue;
      counts.set(p.thread_id as string, (counts.get(p.thread_id as string) ?? 0) + 1);
    }
  }
  return threads.map((t) => ({
    id: t.id as string,
    title: t.title as string,
    school: shownSchool(t.school as string | null),
    bySite: t.school === null,
    answers: counts.get(t.id as string) ?? 0,
    lastPostAt: t.last_post_at as string,
  }));
}

export async function getThread(
  admin: SupabaseClient,
  id: string,
  viewerId: string | null
): Promise<ThreadView | null> {
  const { data: thread } = await admin
    .from("forum_threads")
    .select("id, author_id, school, title, body, screen_result, created_at")
    .eq("id", id)
    .maybeSingle();
  if (!thread || !visibleTo(thread, viewerId)) return null;

  const { data: rows, error } = await admin
    .from("forum_posts")
    .select("id, author_id, school, body, screen_result, is_sample, created_at")
    .eq("thread_id", id)
    .order("created_at", { ascending: true })
    .order("id", { ascending: true })
    .limit(POSTS_LIMIT);
  if (error) console.error("[forum] posts could not be read:", error.message);

  const posts: ForumItem[] = [];
  for (const p of rows ?? []) {
    if (!visibleTo(p, viewerId)) continue;
    const isOwn = viewerId !== null && p.author_id === viewerId;
    const school = shownSchool(p.school as string | null);
    if (p.school && !school && !isOwn) continue;
    posts.push({
      id: p.id as string,
      body: p.body as string,
      school,
      isSample: Boolean(p.is_sample),
      isOwn,
      state: p.screen_result as ScreenState,
      createdAt: p.created_at as string,
    });
  }

  return {
    id: thread.id as string,
    title: thread.title as string,
    body: thread.body as string,
    school: shownSchool(thread.school as string | null),
    bySite: thread.school === null,
    isSample: false,
    isOwn: viewerId !== null && thread.author_id === viewerId,
    state: thread.screen_result as ScreenState,
    createdAt: thread.created_at as string,
    posts,
  };
}

export type WriteResult =
  | { ok: true; id: string; state: ScreenState }
  | { ok: false; message: string };

/** The school a reader posts under, or null when they have none yet. */
async function authorSchool(admin: SupabaseClient, userId: string): Promise<SchoolId | null> {
  const { data } = await admin.from("profiles").select("school").eq("id", userId).maybeSingle();
  return shownSchool((data?.school as string | null) ?? null);
}

const NO_SCHOOL = "Posts are shown under your school. Take the quiz to get one, then come back.";
const OVER_DAY = `You've written ${WRITES_PER_DAY} posts today. You can write again tomorrow.`;
const COULD_NOT_SAVE = "Couldn't save that. Your words are still here; try again.";

/**
 * Writes a question or an answer as pending, if its author is under the
 * day's limit: counted and inserted in one step by forum_write (migration
 * 0032), under a lock per author. Null when written, or what to tell them.
 * Fails closed: an error is not a write.
 */
async function writeUnderLimit(
  admin: SupabaseClient,
  row: { kind: "thread" | "post"; id: string; userId: string; school: SchoolId; threadId: string | null; title: string | null; body: string }
): Promise<string | null> {
  const { data, error } = await admin.rpc("forum_write", {
    p_kind: row.kind,
    p_id: row.id,
    p_author: row.userId,
    p_school: row.school,
    p_thread_id: row.threadId,
    p_title: row.title,
    p_body: row.body,
    p_limit: WRITES_PER_DAY,
  });
  if (error || (data !== "ok" && data !== "limit")) {
    console.error("[forum] write failed:", error?.message ?? `got ${String(data)}`);
    return COULD_NOT_SAVE;
  }
  return data === "limit" ? OVER_DAY : null;
}

// How long a screen's claim on a row holds (screen_started_at, migration
// 0032). A row's first screen is claimed by the insert itself and runs
// with FIRST_SCREEN_REQUEST, at most about a minute in all, so a re-screen
// never starts while it might still be running; the daily re-screening
// job waits ten minutes for the same reason (src/lib/rescreen.ts).
export const SCREEN_CLAIM_MS = 10 * 60 * 1000;
const FIRST_SCREEN_REQUEST = { timeout: 30_000, maxRetries: 1 };
// A re-screen runs while the page is drawn, so each call is short and not
// retried, as the daily job's calls are.
const RESCREEN_REQUEST = { timeout: 10_000, maxRetries: 0 };

/**
 * Screens a row already written as pending, and records the outcome.
 * Paused, over budget, over the screen's daily cap or a failed call all
 * leave it pending, shown to its author alone; it is screened again the
 * next time they open the thread (rescreenOwnPending).
 *
 * A re-screen (`rescreen`) first claims the row: it moves
 * screen_started_at to now only if no screen has started in the last
 * SCREEN_CLAIM_MS, and screens only if that update took. Two page loads
 * at once, a reload or a second tab, so pay for one screen, not two.
 */
async function screenRow(
  admin: SupabaseClient,
  table: "forum_threads" | "forum_posts",
  id: string,
  userId: string,
  quotedClaim: string,
  body: string,
  threadId: string,
  rescreen: boolean
): Promise<ScreenState> {
  // Either switch stops it: KILL_SWITCH_SCREEN, the screen's own, and
  // KILL_SWITCH_JUDGE, which stops all AI (Arthur, 2026-11-09, item 23).
  if (process.env.KILL_SWITCH_SCREEN === "true" || process.env.KILL_SWITCH_JUDGE === "true") return "pending";
  if (await isBudgetExceeded()) return "pending";

  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const { count, error: countError } = await admin
    .from("ai_calls")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .eq("kind", "screen")
    .gte("created_at", since);
  if (countError || (count ?? 0) >= SCREEN_DAILY_CAP) return "pending";

  if (rescreen) {
    const { data: claimed, error: claimError } = await admin
      .from(table)
      .update({ screen_started_at: new Date().toISOString() })
      .eq("id", id)
      .eq("screen_result", "pending")
      .lt("screen_started_at", new Date(Date.now() - SCREEN_CLAIM_MS).toISOString())
      .select("id");
    if (claimError || !claimed || claimed.length === 0) return "pending";
  }

  let screen;
  try {
    screen = await screenAndLog({ quotedClaim, body, userId }, rescreen ? RESCREEN_REQUEST : FIRST_SCREEN_REQUEST);
  } catch (err) {
    console.error("[forum] screen failed:", err instanceof ScreenError ? err.message : String(err));
    return "pending";
  }

  if (screen.result !== "ok") {
    await admin
      .from(table)
      .update({ screen_result: "flagged", screen_reason: `${screen.result}: ${screen.reason}`.slice(0, 300) })
      .eq("id", id)
      .eq("screen_result", "pending");
    return "flagged";
  }
  const { error } = await admin.from(table).update({ screen_result: "ok" }).eq("id", id).eq("screen_result", "pending");
  if (error) return "pending";
  // A thread moves up the list when something new is shown in it.
  await admin.from("forum_threads").update({ last_post_at: new Date().toISOString() }).eq("id", threadId);
  return "ok";
}

export async function createThread(
  admin: SupabaseClient,
  userId: string,
  input: { title: string; body: string }
): Promise<WriteResult> {
  const title = input.title.trim();
  const body = input.body.trim();
  const titleProblem = checkTitle(title);
  if (titleProblem) return { ok: false, message: titleProblemCopy(titleProblem) };
  const bodyProblem = checkThreadBody(body);
  if (bodyProblem) return { ok: false, message: postProblemCopy(bodyProblem) };

  const school = await authorSchool(admin, userId);
  if (!school) return { ok: false, message: NO_SCHOOL };

  const id = newId();
  const refused = await writeUnderLimit(admin, { kind: "thread", id, userId, school, threadId: null, title, body });
  if (refused) return { ok: false, message: refused };
  // A new question is screened against itself: there is nothing it answers.
  const state = await screenRow(admin, "forum_threads", id, userId, title, body ? `${title}\n\n${body}` : title, id, false);
  return { ok: true, id, state };
}

export async function createPost(
  admin: SupabaseClient,
  userId: string,
  input: { threadId: string; body: string }
): Promise<WriteResult> {
  const body = input.body.trim();
  const problem = checkPost(body);
  if (problem) return { ok: false, message: postProblemCopy(problem) };

  const { data: thread } = await admin
    .from("forum_threads")
    .select("id, title, screen_result")
    .eq("id", input.threadId)
    .maybeSingle();
  // Only a thread others can see takes answers, its author's included: a
  // held question is not a place to talk yet.
  if (!thread || thread.screen_result !== "ok") return { ok: false, message: "That thread isn't open." };

  const school = await authorSchool(admin, userId);
  if (!school) return { ok: false, message: NO_SCHOOL };

  const id = newId();
  const refused = await writeUnderLimit(admin, { kind: "post", id, userId, school, threadId: thread.id as string, title: null, body });
  if (refused) return { ok: false, message: refused };
  const state = await screenRow(admin, "forum_posts", id, userId, thread.title as string, body, thread.id as string, false);
  return { ok: true, id, state };
}

const RESCREEN_PER_VISIT = 2;

/**
 * The reader's own posts in this thread that are still pending, screened
 * again, oldest first, at most two per visit. Each goes through the same
 * checks as a new post, so a paused screen, the budget and the daily cap
 * still hold. Returns how many changed state.
 */
export async function rescreenOwnPending(
  admin: SupabaseClient,
  threadId: string,
  userId: string
): Promise<number> {
  const { data: thread } = await admin
    .from("forum_threads")
    .select("id, title, body, author_id, screen_result")
    .eq("id", threadId)
    .maybeSingle();
  if (!thread) return 0;
  // A thread still pending has no posts (createPost refuses them), so its
  // own screen is the only one to try.
  if (thread.screen_result === "pending") {
    if (thread.author_id !== userId) return 0;
    const body = thread.body ? `${thread.title}\n\n${thread.body}` : (thread.title as string);
    const state = await screenRow(admin, "forum_threads", threadId, userId, thread.title as string, body, threadId, true);
    return state === "pending" ? 0 : 1;
  }
  if (thread.screen_result !== "ok") return 0;
  let changed = 0;
  const { data: pending } = await admin
    .from("forum_posts")
    .select("id, body")
    .eq("thread_id", threadId)
    .eq("author_id", userId)
    .eq("screen_result", "pending")
    .lt("screen_started_at", new Date(Date.now() - SCREEN_CLAIM_MS).toISOString())
    .order("created_at", { ascending: true })
    .limit(RESCREEN_PER_VISIT);
  for (const p of pending ?? []) {
    const state = await screenRow(admin, "forum_posts", p.id as string, userId, thread.title as string, p.body as string, threadId, true);
    if (state !== "pending") changed++;
  }
  return changed;
}

/**
 * A reader's report. One per reader per thing (migration 0032's unique
 * indexes), so a second press changes nothing. At REPORTS_TO_HIDE distinct
 * readers the thing is taken down until someone looks at it. A reader
 * cannot report their own words, or anything they cannot see.
 */
export async function report(
  admin: SupabaseClient,
  userId: string,
  input: { kind: "thread" | "post"; id: string; reason: ReportReason }
): Promise<{ ok: true } | { ok: false; message: string }> {
  const table = input.kind === "thread" ? "forum_threads" : "forum_posts";
  const gone = { ok: false as const, message: "That isn't there any more." };
  const { data: row } = await admin
    .from(table)
    .select(input.kind === "thread" ? "id, author_id, school, screen_result" : "id, author_id, school, screen_result, thread_id")
    .eq("id", input.id)
    .maybeSingle<{ id: string; author_id: string | null; school: string | null; screen_result: string; thread_id?: string }>();
  // Only what the page offers to report: a shown question or answer, under
  // a school this build shows. The site's own question (no school) is not
  // a reader's to take down.
  if (!row || row.screen_result !== "ok" || !shownSchool(row.school)) return gone;
  if (row.author_id === userId) return { ok: false, message: "You can't report your own post." };
  if (input.kind === "post") {
    const { data: thread } = await admin.from("forum_threads").select("screen_result").eq("id", row.thread_id ?? "").maybeSingle();
    if (!thread || thread.screen_result !== "ok") return gone;
  }

  const column = input.kind === "thread" ? "thread_id" : "post_id";
  const { error } = await admin.from("forum_reports").insert({
    id: newId(),
    [column]: input.id,
    reporter_id: userId,
    reason: input.reason,
  });
  // 23505: this reader already reported it, which is a success to them.
  if (error && error.code !== "23505") {
    console.error("[forum] report insert failed:", error.message);
    return { ok: false, message: "Couldn't send that report. Try again." };
  }

  const { count } = await admin
    .from("forum_reports")
    .select("id", { count: "exact", head: true })
    .eq(column, input.id)
    .is("resolved_at", null);
  if ((count ?? 0) >= REPORTS_TO_HIDE) {
    await admin
      .from(table)
      .update({ screen_result: "removed", screen_reason: `reports: ${count} readers` })
      .eq("id", input.id)
      .eq("screen_result", "ok");
  }
  return { ok: true };
}
