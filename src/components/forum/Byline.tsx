import { SampleLabel } from "@/components/sample/SampleLabel";
import { schoolColourVar, schoolName } from "@/lib/school-registry";
import { forumDate, ownStatusCopy, type ScreenState } from "@/lib/forum";
import type { SchoolId } from "@/lib/types";

/**
 * Who said it, as far as the forum says: the school it was written under,
 * never a name. "You" on the reader's own, and the "AI" tag on a sample's
 * (src/lib/sample.ts). A thread with no school is one the site asks.
 */
export function Byline({
  school,
  isOwn,
  isSample,
  createdAt,
  state,
  fallback,
}: {
  school: SchoolId | null;
  isOwn: boolean;
  isSample: boolean;
  createdAt: string;
  state: ScreenState;
  /** Shown in place of a school when there is none. */
  fallback: string;
}) {
  const status = isOwn ? ownStatusCopy(state) : null;
  return (
    <div className="flex flex-wrap items-center gap-x-2 text-sm text-ink-mid">
      {school && (
        <span aria-hidden="true" className="size-2.5 shrink-0 rounded-full" style={{ background: schoolColourVar(school) }} />
      )}
      <span className="font-semibold text-ink">{school ? schoolName(school) : fallback}</span>
      {isOwn && <span className="font-semibold">· You</span>}
      {isSample && <SampleLabel />}
      <span className="font-mono text-xs text-ink-soft">{forumDate(createdAt)}</span>
      {status && <span className="basis-full text-sm text-ink-mid">{status}</span>}
    </div>
  );
}
