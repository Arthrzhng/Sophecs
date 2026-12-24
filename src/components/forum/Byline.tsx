import { schoolColourVar, schoolName } from "@/lib/school-registry";
import { forumDate, ownStatusCopy, type ScreenState } from "@/lib/forum";
import type { SchoolId } from "@/lib/types";

/**
 * Who said it, as far as the forum says: the school it was written under,
 * never a name, and "You" on the reader's own. A sample's answer carries
 * no tag of its own: the thread says once that it holds sample responses
 * (FORUM_SAMPLE_LINE, src/lib/sample.ts). A thread with no school is one
 * the site asks, and names no asker: only its date (Arthur, 2026-12-24).
 */
export function Byline({
  school,
  isOwn,
  createdAt,
  state,
  fallback,
}: {
  school: SchoolId | null;
  isOwn: boolean;
  createdAt: string;
  state: ScreenState;
  /** Shown in place of a school when there is none; null shows nothing. */
  fallback: string | null;
}) {
  const status = isOwn ? ownStatusCopy(state) : null;
  return (
    <div className="flex flex-wrap items-center gap-x-2 text-sm text-ink-mid">
      {school && (
        <span aria-hidden="true" className="size-2.5 shrink-0 rounded-full" style={{ background: schoolColourVar(school) }} />
      )}
      {(school || fallback) && <span className="font-semibold text-ink">{school ? schoolName(school) : fallback}</span>}
      {isOwn && <span className="font-semibold">· You</span>}
      <span className="font-mono text-xs text-ink-soft">{forumDate(createdAt)}</span>
      {status && <span className="basis-full text-sm text-ink-mid">{status}</span>}
    </div>
  );
}
