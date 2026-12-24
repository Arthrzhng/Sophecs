import Link from "next/link";
import { notFound } from "next/navigation";
import { Page } from "@/components/layout/Page";
import { EmptyState } from "@/components/ui/EmptyState";
import { Composer } from "@/components/forum/Composer";
import { forumAvailable, listThreads } from "@/lib/forum-data";
import { createAdminClient } from "@/lib/supabase/admin";
import { forumViewer } from "@/lib/forum-viewer";
import { answerCount, forumDate } from "@/lib/forum";
import { schoolColourVar, schoolName } from "@/lib/school-registry";

export const metadata = {
  title: "Forum · Sophecs",
  description: "Questions worth arguing about, answered from each school.",
};

// Read on every request: what is shown depends on the reader, and a build
// without FORUM must 404 rather than prerender an empty page.
export const dynamic = "force-dynamic";

export default async function ForumPage() {
  if (!forumAvailable()) notFound();
  const admin = createAdminClient();
  const [threads, viewer] = await Promise.all([listThreads(admin), forumViewer(admin)]);

  return (
    <Page width="read" rhythm="path">
      <h1 className="text-xl font-extrabold tracking-tight text-ink">Forum</h1>
      <p className="mt-3 max-w-[54ch] text-base leading-relaxed text-ink-mid">
        Questions worth arguing about. Every answer is shown under the school it was written from, never under a name.
      </p>

      <section aria-labelledby="threads" className="mt-10">
        <h2 id="threads" className="sr-only">
          Questions
        </h2>
        {threads.length === 0 ? (
          <EmptyState title="No questions yet" body="Ask the first one below." />
        ) : (
          <ul className="divide-y-2 divide-rule border-y-2 border-rule">
            {threads.map((t) => (
              <li key={t.id}>
                <Link href={`/forum/${t.id}`} className="block py-4 hover:bg-surface">
                  <span className="block font-serif text-md leading-snug text-ink">{t.title}</span>
                  <span className="mt-1 flex flex-wrap items-center gap-x-2 text-sm text-ink-mid">
                    {t.school && (
                      <span aria-hidden="true" className="size-2.5 shrink-0 rounded-full" style={{ background: schoolColourVar(t.school) }} />
                    )}
                    {/* The site's own questions name no asker (Arthur, 2026-12-24). */}
                    {!t.bySite && <span>{t.school ? `Asked from ${schoolName(t.school)}` : "Asked by a reader"}</span>}
                    <span>{t.bySite ? "" : "· "}{answerCount(t.answers)}</span>
                    <span className="font-mono text-xs text-ink-soft">{forumDate(t.lastPostAt)}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="ask" className="mt-12">
        <h2 id="ask" className="text-lg font-extrabold tracking-tight text-ink">
          Ask a question
        </h2>
        <div className="mt-4">
          {!viewer ? (
            <p className="text-sm text-ink-mid">
              <Link href="/login?next=/forum" className="font-semibold text-ink underline">
                Sign in
              </Link>{" "}
              to ask or answer.
            </p>
          ) : !viewer.school ? (
            <p className="text-sm text-ink-mid">
              Posts are shown under your school.{" "}
              <Link href="/quiz" className="font-semibold text-ink underline">
                Take the quiz
              </Link>{" "}
              to get one.
            </p>
          ) : (
            <Composer mode="thread" userId={viewer.id} school={viewer.school} />
          )}
        </div>
      </section>
    </Page>
  );
}
