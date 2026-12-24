// The thread page: a thread holding sample answers says so once, and no
// answer carries a tag of its own. Arthur, 2026-12-20: "just say it
// contains sample responses but no need to list an individual response as
// a sample". src/app/forum/[id]/page.tsx.
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

const posts = [
  { id: "a", body: "An answer written by a sample, long enough.", school: "stoicism", isSample: true, isOwn: false, state: "ok", createdAt: "2026-12-20T12:00:00Z" },
  { id: "c", body: "Another answer written by a sample, long enough.", school: "buddhist", isSample: true, isOwn: false, state: "ok", createdAt: "2026-12-20T12:00:30Z" },
  { id: "b", body: "An answer written by a reader, long enough.", school: "utilitarianism", isSample: false, isOwn: false, state: "ok", createdAt: "2026-12-20T12:01:00Z" },
];
let withSamples = true;
let onlyOneSample = false;
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }));
vi.mock("@/lib/forum-viewer", () => ({ forumViewer: async () => null }));
vi.mock("@/lib/forum-data", () => ({
  forumAvailable: () => true,
  rescreenOwnPending: async () => 0,
  getThread: async () => ({
    id: "t1",
    title: "What should matter most in a human life?",
    body: "",
    school: null,
    bySite: true,
    isSample: false,
    isOwn: false,
    state: "ok",
    createdAt: "2026-03-14T11:00:00Z",
    posts: !withSamples ? posts.filter((p) => !p.isSample) : onlyOneSample ? posts.filter((p) => p.id !== "c") : posts,
  }),
}));

import ThreadPage from "@/app/forum/[id]/page";
import { FORUM_SAMPLE_LINE, FORUM_SAMPLE_LINE_ONE, SAMPLE_TAG } from "@/lib/sample";

async function render() {
  return renderToStaticMarkup(await ThreadPage({ params: Promise.resolve({ id: "t1" }) }));
}

describe("a forum thread", () => {
  it("says once that it contains sample responses, and tags no answer", async () => {
    withSamples = true;
    onlyOneSample = false;
    const html = await render();
    expect(html.split(FORUM_SAMPLE_LINE.link).length - 1).toBe(1);
    expect(html).toContain("This thread contains ");
    expect(html).toContain('href="/method#samples"');
    // The tag's own markup (SampleLabel) is a <details> holding SAMPLE_TAG.
    expect(html).not.toContain("<details");
    expect(html).not.toMatch(new RegExp(`>${SAMPLE_TAG}<`));
    expect(html).toContain("An answer written by a sample");
  });

  // Arthur, 2026-12-24: "don't say asked by Sophecs". The site's own
  // question shows its date and no asker.
  it("names no asker on the site's own question", async () => {
    withSamples = true;
    onlyOneSample = false;
    const html = await render();
    expect(html).not.toContain("Asked by");
    expect(html).not.toContain(">Sophecs<");
    // The question's own date, which no answer here carries.
    expect(html).toContain("14 Mar");
  });

  it("says it in the singular when there is one sample answer", async () => {
    withSamples = true;
    onlyOneSample = true;
    const html = await render();
    expect(html).toContain(`This thread contains <a`);
    expect(html.split(FORUM_SAMPLE_LINE_ONE.link).length - 1).toBe(1);
    expect(html).not.toContain(FORUM_SAMPLE_LINE.link);
  });

  it("says nothing about samples when it holds none", async () => {
    withSamples = false;
    expect(await render()).not.toContain(FORUM_SAMPLE_LINE.link);
  });
});

describe("the samples' explanation", () => {
  it("covers the forum's sample responses only on a build with the forum", async () => {
    const { SampleAccounts } = await import("@/components/how-it-works/JudgeMethod");
    // The sentence before its apostrophe, which the markup escapes.
    const FORUM_SAMPLE_EXPLANATION = (await import("@/lib/sample")).FORUM_SAMPLE_EXPLANATION.split("'")[0];
    const before = process.env.FORUM;
    try {
      process.env.FORUM = "1";
      expect(renderToStaticMarkup(SampleAccounts())).toContain(FORUM_SAMPLE_EXPLANATION);
      process.env.FORUM = "";
      expect(renderToStaticMarkup(SampleAccounts())).not.toContain(FORUM_SAMPLE_EXPLANATION);
    } finally {
      if (before === undefined) delete process.env.FORUM;
      else process.env.FORUM = before;
    }
  });
});
