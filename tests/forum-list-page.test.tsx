// The forum list: the site's own questions name no asker (Arthur,
// 2026-12-24: "don't say asked by Sophecs"), a reader's shows the school it
// was asked from, or "a reader" under a school this build does not show.
// src/app/forum/page.tsx.
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }));
vi.mock("@/lib/forum-viewer", () => ({ forumViewer: async () => null }));
vi.mock("@/lib/forum-data", () => ({
  forumAvailable: () => true,
  listThreads: async () => [
    { id: "site1", title: "A question the site asks", school: null, bySite: true, answers: 42, lastPostAt: "2026-04-08T10:00:00Z" },
    { id: "read1", title: "A question a reader asks", school: "stoicism", bySite: false, answers: 3, lastPostAt: "2026-12-20T10:00:00Z" },
    { id: "read2", title: "A question under a hidden school", school: null, bySite: false, answers: 1, lastPostAt: "2026-12-19T10:00:00Z" },
  ],
}));

import ForumPage from "@/app/forum/page";

function row(html: string, id: string): string {
  const start = html.indexOf(`href="/forum/${id}"`);
  return html.slice(start, html.indexOf("</a>", start));
}

describe("the forum list", () => {
  it("names no asker on the site's own question, and no stray separator", async () => {
    const html = renderToStaticMarkup(await ForumPage());
    const site = row(html, "site1");
    expect(site).not.toContain("Asked");
    expect(site).not.toContain("Sophecs");
    expect(site).not.toContain("·");
    expect(site).toContain("42 answers");
    expect(site).toContain("8 Apr");
    expect(row(html, "read1")).toMatch(/Asked from [^<]+<\/span><span>· 3 answers/);
    expect(row(html, "read2")).toContain("Asked by a reader");
  });
});
