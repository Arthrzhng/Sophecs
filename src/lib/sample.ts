// Sample accounts: the words the site uses for them, in one place.
//
// A sample account is one the sample activity workflow created, marked
// `is_sample` in the database (migration 0023). Its activity renders
// through the ordinary pages, and wherever its work is shown it carries the
// tag below. docs/sample-activity.md has the design.

// Arthur, 2026-11-08: readers see "sample" as little as possible. What
// stays is the minimum below; nothing else on the site names a sample.

// The one tag beside a sample's work wherever it is shown: a verdict, a
// result, a challenge, an exchange. Small and quiet (SampleLabel).
export const SAMPLE_TAG = "AI";

// The explanation on /how-it-works#samples, which the tag also opens to.
// Arthur, 2026-11-08, item 2, verbatim: "Samples explanation on
// /how-it-works: "Sample accounts are run by AI. They show what arguing
// here looks like, and when no one else is free you can argue against
// one, because philosophy needs someone to argue with." Ship the first two
// sentences now and add the third when (1) is live." (1) is the AI that
// writes a sample's side of an exchange. The full form is his text word
// for word; his third is the clause after "looks like", so the short form
// ends there. SAMPLE_REPLIES is written
// into the build as a constant (next.config.ts), so the server and a
// client component that shows the tag read the same words.
const SAMPLE_EXPLANATION_SHORT = "Sample accounts are run by AI. They show what arguing here looks like.";
const SAMPLE_EXPLANATION_FULL =
  "Sample accounts are run by AI. They show what arguing here looks like, and when no one else is free you can argue against one, because philosophy needs someone to argue with.";
export const SAMPLE_EXPLANATION =
  process.env.SAMPLE_REPLIES === "1" ? SAMPLE_EXPLANATION_FULL : SAMPLE_EXPLANATION_SHORT;

// The one line on an exchange with a sample, before the reader writes
// (Arthur, 2026-11-08).
export const SAMPLE_WRITING_LINE = "You're arguing with an AI sample account.";

// Offered when no one else is free on a motion (FindCounterpartButton).
export const SAMPLE_OFFER = "No one else is free on this motion right now. You can wait for someone, or argue now against an AI sample account.";
export const SAMPLE_OFFER_ACTION = "Argue now";

// On a sample's verdict, inside the tag: its scores come from a template,
// and the page must not let them pass for the judge's.
export const SAMPLE_JUDGE_NOTE = "The judge did not read this argument.";

// The one line on /schools, under the table, when sample accounts count in
// it. Arthur, 2026-11-09, item 1: "Extend /schools' line to: 'Includes
// sample accounts, run by AI, whose marks are not the judge's.' No other
// new label."
export const SCHOOLS_SAMPLE_LINE = "Includes sample accounts, run by AI, whose marks are not the judge's.";

// The forum: one line on a thread that holds sample answers, and no tag on
// each answer. Arthur, 2026-12-20: "for the responses to the thread, just
// say it contains sample responses but no need to list an individual
// response as a sample because that distracts from the quality of the
// responses." The words "sample responses" open the samples' explanation
// (SAMPLES_HREF: /how-it-works#samples on a SIX_SCHOOLS build,
// /method#samples on one without), which says they are run by AI.
export const FORUM_SAMPLE_LINE = { before: "This thread contains ", link: "sample responses", after: "." } as const;
// The second paragraph of the samples' explanation, on a build with the
// forum: its sample answers have no account, so "sample accounts" alone
// does not cover them (decided for Arthur, 2026-12-21, at his request).
export const FORUM_SAMPLE_EXPLANATION =
  "Sample responses in the forum are written by AI in the same way. Each answers as one school would, and none is a person's view.";

// A thread with one sample answer says so in the singular (decided for
// Arthur, 2026-12-21, at his request: "decide on these for me").
export const FORUM_SAMPLE_LINE_ONE = { before: "This thread contains ", link: "a sample response", after: "." } as const;
export function forumSampleLine(samples: number) {
  return samples === 1 ? FORUM_SAMPLE_LINE_ONE : FORUM_SAMPLE_LINE;
}

// The small mark on a sample page's share and preview images, which travel
// without the tag beside them.
export const SAMPLE_IMAGE_MARK = "AI sample";

/**
 * The words around a result's point on the map of the schools. A sample's
 * are about the answers, not a person (Arthur, 2026-11-08: "Never present a
 * sample as a person"); anyone else's result, seen by someone other than its
 * owner, is about them.
 */
export function resultMapWords(isSample: boolean): { title: string; whose: "their" | "these answers" } {
  return isSample
    ? { title: "Where these answers landed, on the map of the schools", whose: "these answers" }
    : { title: "Where these answers put them, on the map of the schools", whose: "their" };
}

/**
 * A page showing a sample passes no referrer to the next page (Arthur,
 * 2026-11-05: "no-referrer policy on sample pages"; docs/decisions.md,
 * "Arthur's rulings of 2026-11-05 on Checkpoint A", 18). Without it, a page
 * opened from one would report the sample page's address: as its
 * document.referrer, which reaches PostHog's page_viewed and is stored on
 * a reader's own quiz result (QuizShell, submitQuizResult), and as the
 * Referer header, which /r/[id] reads into card_viewed and
 * share_page_viewed. The root layout states the browsers' default for
 * every other page, which puts it back after a client-side navigation
 * away from a sample page.
 */
export const SAMPLE_PAGE_REFERRER = "no-referrer" as const;

/**
 * Metadata for a page that shows a sample: a plain title, with no "Sample"
 * in it (Arthur, 2026-11-08), and no referrer passed on. The page's preview image, its own opengraph-image or
 * the one named here, carries the sample mark.
 */
export function sampleMetadata(title: string, image?: { url: string; alt: string }) {
  // A page whose own segment has no opengraph-image names one here; it
  // must be a 1200 by 630 image that carries the sample mark itself.
  const images = image ? [{ url: image.url, width: 1200, height: 630, alt: image.alt }] : undefined;
  return {
    title,
    referrer: SAMPLE_PAGE_REFERRER,
    openGraph: { title, siteName: "Sophecs", type: "website" as const, ...(images && { images }) },
    twitter: { card: "summary_large_image" as const, title, ...(images && { images }) },
  };
}
