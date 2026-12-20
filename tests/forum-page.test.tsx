// The thread page: a thread holding sample answers says so once, and no
// answer carries a tag of its own. Arthur, 2026-12-20: "just say it
// contains sample responses but no need to list an individual response as
// a sample". src/app/forum/[id]/page.tsx.
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

const posts = [
  { id: "a", body: "An answer written by a sample, long enough.", school: "stoicism", isSample: true, isOwn: false, state: "ok", createdAt: "2026-12-20T12:00:00Z" },
  { id: "b", body: "An answer written by a reader, long enough.", school: "utilitarianism", isSample: false, isOwn: false, state: "ok", createdAt: "2026-12-20T12:01:00Z" },
];
let withSamples = true;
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
    createdAt: "2026-12-20T11:00:00Z",
    posts: withSamples ? posts : posts.filter((p) => !p.isSample),
  }),
}));

import ThreadPage from "@/app/forum/[id]/page";
import { FORUM_SAMPLE_LINE, SAMPLE_TAG } from "@/lib/sample";

async function render() {
  return renderToStaticMarkup(await ThreadPage({ params: Promise.resolve({ id: "t1" }) }));
}

describe("a forum thread", () => {
  it("says once that it contains sample responses, and tags no answer", async () => {
    withSamples = true;
    const html = await render();
    expect(html.split(FORUM_SAMPLE_LINE.link).length - 1).toBe(1);
    expect(html).toContain("This thread contains ");
    expect(html).toContain('href="/method#samples"');
    // The tag's own markup (SampleLabel) is a <details> holding SAMPLE_TAG.
    expect(html).not.toContain("<details");
    expect(html).not.toMatch(new RegExp(`>${SAMPLE_TAG}<`));
    expect(html).toContain("An answer written by a sample");
  });

  it("says nothing about samples when it holds none", async () => {
    withSamples = false;
    expect(await render()).not.toContain(FORUM_SAMPLE_LINE.link);
  });
});
