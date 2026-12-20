// The forum's rules, in one place. Pure: no `server-only`, no database, so
// the limits are unit-testable and the composers can show the same counts
// the server enforces. src/lib/forum-data.ts does the reading and writing.
//
// Arthur, 2026-12-20: "Build a forum feature". The forum is off unless the
// build has FORUM=1 (next.config.ts), and it needs migration 0032 before it
// can answer anyone, which is his decision (a).

// The bounds the database holds too (migration 0032's checks). Changing one
// here without the other moves the refusal from a sentence to an error.
export const TITLE_MIN = 10;
export const TITLE_MAX = 140;
export const THREAD_BODY_MAX = 1200;
export const POST_MIN = 20;
export const POST_MAX = 1200;

/**
 * How many questions and answers, together, one reader may write in 24
 * hours, counted and written in one step by forum_write (migration 0032).
 * Set to the screen's daily cap (SCREEN_DAILY_CAP, src/lib/screen.ts) so
 * the forum alone cannot write more than the screen will check in a day.
 * That cap is shared with counterpart replies, so a reader who has also
 * replied there today can still have posts that wait, unscreened, until
 * they open the thread on a later day (rescreenOwnPending). A rate limit,
 * so Arthur's to change (d).
 */
export const WRITES_PER_DAY = 8;

/**
 * Distinct readers' reports that take a post or thread down until someone
 * looks at it. Three, so one reader cannot silence another and a pile-on
 * by a small group still needs more than two of them.
 */
export const REPORTS_TO_HIDE = 3;

export const REPORT_REASONS = ["harassment", "personal_info", "off_topic", "spam", "other"] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];

export const REPORT_REASON_LABELS: Record<ReportReason, string> = {
  harassment: "It attacks a person",
  personal_info: "It gives away who someone is",
  off_topic: "It isn't about the question",
  spam: "It's spam",
  other: "Something else",
};

export type ScreenState = "pending" | "ok" | "flagged" | "removed";

// What an author is told about their own post or thread when it is not
// shown to others. Every other reader sees nothing of it.
export const FORUM_SAVED_COPY = "Saved. Others will see it once it has been checked.";
export const FORUM_HELD_COPY = "Held for review. Others can't see it.";
export const FORUM_REMOVED_COPY = "Taken down. Others can't see it.";

export function ownStatusCopy(state: ScreenState): string | null {
  if (state === "pending") return FORUM_SAVED_COPY;
  if (state === "flagged") return FORUM_HELD_COPY;
  if (state === "removed") return FORUM_REMOVED_COPY;
  return null;
}

export const FORUM_RULES_COPY =
  "Posts are checked before others see them. No names, schools, places or links. Argue with the idea, not the person.";

export type TitleProblem = "too_short" | "too_long";
export type BodyProblem = "too_short" | "too_long";

export function checkTitle(title: string): TitleProblem | null {
  const n = title.trim().length;
  if (n < TITLE_MIN) return "too_short";
  if (n > TITLE_MAX) return "too_long";
  return null;
}

export function checkThreadBody(body: string): BodyProblem | null {
  return body.trim().length > THREAD_BODY_MAX ? "too_long" : null;
}

export function checkPost(body: string): BodyProblem | null {
  const n = body.trim().length;
  if (n < POST_MIN) return "too_short";
  if (n > POST_MAX) return "too_long";
  return null;
}

export function titleProblemCopy(problem: TitleProblem): string {
  return problem === "too_short"
    ? `Ask it in at least ${TITLE_MIN} characters.`
    : `Keep the question under ${TITLE_MAX} characters.`;
}

export function postProblemCopy(problem: BodyProblem, max: number = POST_MAX): string {
  return problem === "too_short" ? `Write at least ${POST_MIN} characters.` : `Keep it under ${max} characters.`;
}

export function isReportReason(value: unknown): value is ReportReason {
  return typeof value === "string" && (REPORT_REASONS as readonly string[]).includes(value);
}

/**
 * Whether a reader sees a post or thread: everyone sees what passed the
 * screen, and an author also sees their own whatever became of it.
 */
export function visibleTo(
  item: { screen_result: string; author_id: string | null },
  viewerId: string | null
): boolean {
  if (item.screen_result === "ok") return true;
  return viewerId !== null && item.author_id === viewerId;
}

/** "20 Dec", or "20 Dec 2025" outside the current year. */
export function forumDate(iso: string, now: Date = new Date()): string {
  const d = new Date(iso);
  const sameYear = d.getUTCFullYear() === now.getUTCFullYear();
  return d.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    ...(sameYear ? {} : { year: "numeric" }),
    timeZone: "UTC",
  });
}

export function answerCount(n: number): string {
  return n === 1 ? "1 answer" : `${n} answers`;
}
