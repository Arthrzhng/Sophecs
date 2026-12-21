import Link from "next/link";
import { notFound } from "next/navigation";
import { Page } from "@/components/layout/Page";
import { Byline } from "@/components/forum/Byline";
import { Composer } from "@/components/forum/Composer";
import { ReportButton } from "@/components/forum/ReportButton";
import { forumAvailable, getThread, rescreenOwnPending } from "@/lib/forum-data";
import { createAdminClient } from "@/lib/supabase/admin";
import { forumViewer } from "@/lib/forum-viewer";
import { answerCount } from "@/lib/forum";
import { forumSampleLine, SAMPLE_PAGE_REFERRER } from "@/lib/sample";
import { SAMPLES_HREF } from "@/lib/nav-routes";

export const dynamic = "force-dynamic";

// A page that shows a sample passes no referrer on (src/lib/sample.ts), and
// the site's own question always carries samples' answers, so every thread
// page does the same. The title is the question.
export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  if (!forumAvailable()) return { title: "Forum · Sophecs" };
  const { id } = await params;
  const admin = createAdminClient();
  const thread = await getThread(admin, id, null);
  return { title: thread ? `${thread.title} · Sophecs` : "Forum · Sophecs", referrer: SAMPLE_PAGE_REFERRER };
}

export default async function ThreadPage({ params }: { params: Promise<{ id: string }> }) {
  if (!forumAvailable()) notFound();
  const { id } = await params;
  const admin = createAdminClient();
  const viewer = await forumViewer(admin);
  // The reader's own posts that are still waiting are screened again before
  // the page is read, so a post saved while the screen was paused or over
  // its daily cap is shown once it can be.
  if (viewer) await rescreenOwnPending(admin, id, viewer.id);
  const thread = await getThread(admin, id, viewer?.id ?? null);
  if (!thread) notFound();
  const shown = thread.posts.filter((p) => p.state === "ok").length;
  const samples = thread.posts.filter((p) => p.isSample).length;
  const sampleLine = forumSampleLine(samples);

  return (
    <Page width="read" rhythm="path">
      <Link href="/forum" className="text-sm font-semibold text-ink-mid hover:text-ink">
        ← Forum
      </Link>
      <h1 className="mt-4 font-serif text-xl leading-tight text-ink">{thread.title}</h1>
      <div className="mt-3">
        <Byline
          school={thread.school}
          isOwn={thread.isOwn}
          createdAt={thread.createdAt}
          state={thread.state}
          fallback={thread.bySite ? "Asked by Sophecs" : "Asked by a reader"}
        />
      </div>
      {thread.body && <p className="mt-4 whitespace-pre-line font-serif text-md leading-relaxed text-ink">{thread.body}</p>}
      {viewer && !thread.isOwn && thread.state === "ok" && thread.school && <ReportButton kind="thread" id={thread.id} />}

      <section aria-labelledby="answers" className="mt-10">
        <h2 id="answers" className="text-lg font-extrabold tracking-tight text-ink">
          {answerCount(shown)}
        </h2>
        {samples > 0 && (
          <p className="mt-2 text-sm text-ink-mid">
            {sampleLine.before}
            <Link href={SAMPLES_HREF} className="font-semibold text-ink underline">
              {sampleLine.link}
            </Link>
            {sampleLine.after}
          </p>
        )}
        <ol className="mt-4 divide-y-2 divide-rule border-y-2 border-rule">
          {thread.posts.map((p) => (
            <li key={p.id} id={`post-${p.id}`} className="py-5">
              <Byline school={p.school} isOwn={p.isOwn} createdAt={p.createdAt} state={p.state} fallback="A reader" />
              <p className="mt-2 whitespace-pre-line font-serif text-base leading-relaxed text-ink">{p.body}</p>
              {viewer && !p.isOwn && p.state === "ok" && <ReportButton kind="post" id={p.id} />}
            </li>
          ))}
        </ol>
      </section>

      <section aria-labelledby="answer" className="mt-12">
        <h2 id="answer" className="sr-only">
          Answer
        </h2>
        {thread.state !== "ok" ? null : !viewer ? (
          <p className="text-sm text-ink-mid">
            <Link href={`/login?next=/forum/${thread.id}`} className="font-semibold text-ink underline">
              Sign in
            </Link>{" "}
            to answer.
          </p>
        ) : !viewer.school ? (
          <p className="text-sm text-ink-mid">
            Answers are shown under your school.{" "}
            <Link href="/quiz" className="font-semibold text-ink underline">
              Take the quiz
            </Link>{" "}
            to get one.
          </p>
        ) : (
          <Composer mode="answer" threadId={thread.id} userId={viewer.id} school={viewer.school} />
        )}
      </section>
    </Page>
  );
}
