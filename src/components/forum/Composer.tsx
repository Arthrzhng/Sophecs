"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ChunkyButton } from "@/components/daily-path/ChunkyButton";
import { answerThread, startThread } from "@/app/forum/actions";
import {
  FORUM_HELD_COPY,
  FORUM_RULES_COPY,
  FORUM_SAVED_COPY,
  POST_MAX,
  POST_MIN,
  THREAD_BODY_MAX,
  TITLE_MAX,
  TITLE_MIN,
  checkPost,
  checkThreadBody,
  checkTitle,
} from "@/lib/forum";
import type { SchoolId } from "@/lib/types";

type Status = { kind: "editing" } | { kind: "sending" } | { kind: "error"; message: string } | { kind: "done"; note: string | null };

const FIELD =
  "mt-2 w-full resize-y rounded-chunky border-2 border-rule-strong bg-surface p-4 font-serif text-base leading-relaxed text-ink";

/**
 * Both forum editors: an answer under a thread, or a new question. A draft
 * is kept on this device for this account only, as the other editors keep
 * theirs, and cleared once it is sent.
 */
export function Composer({
  mode,
  threadId,
  userId,
  school,
}: {
  mode: "answer" | "thread";
  threadId?: string;
  userId: string;
  /** The sender's own school: the button belongs to whoever presses it. */
  school: SchoolId;
}) {
  const router = useRouter();
  const draftKey = `draft:forum:${mode}:${threadId ?? "new"}:${userId}`;
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [status, setStatus] = useState<Status>({ kind: "editing" });

  useEffect(() => {
    try {
      const saved = localStorage.getItem(draftKey);
      if (saved) {
        const parsed = JSON.parse(saved) as { title?: string; body?: string };
        if (parsed.title) setTitle(parsed.title);
        if (parsed.body) setBody(parsed.body);
      }
    } catch {
      // Best-effort only.
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const id = setInterval(() => {
      try {
        if (title || body) localStorage.setItem(draftKey, JSON.stringify({ title, body }));
      } catch {
        // Best-effort only.
      }
    }, 2000);
    return () => clearInterval(id);
  }, [title, body, draftKey]);

  const max = mode === "thread" ? THREAD_BODY_MAX : POST_MAX;
  const chars = body.trim().length;
  const titleChars = title.trim().length;
  const valid =
    mode === "thread" ? checkTitle(title) === null && checkThreadBody(body) === null : checkPost(body) === null;
  const canSend = valid && status.kind !== "sending";

  async function send() {
    if (!canSend) return;
    setStatus({ kind: "sending" });
    let result;
    try {
      result = mode === "thread" ? await startThread(title, body) : await answerThread(threadId, body);
    } catch {
      setStatus({ kind: "error", message: "Couldn't send that. Your words are still here." });
      return;
    }
    if (!result.ok) {
      setStatus({ kind: "error", message: result.message });
      return;
    }
    try {
      localStorage.removeItem(draftKey);
    } catch {
      // Non-fatal.
    }
    setTitle("");
    setBody("");
    if (mode === "thread") {
      router.push(`/forum/${result.id}`);
      return;
    }
    setStatus({
      kind: "done",
      note: result.state === "ok" ? null : result.state === "flagged" ? FORUM_HELD_COPY : FORUM_SAVED_COPY,
    });
    router.refresh();
  }

  return (
    <div>
      {mode === "thread" && (
        <>
          <label htmlFor="forum-title" className="block text-sm font-bold text-ink">
            Your question
          </label>
          <input
            id="forum-title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            maxLength={TITLE_MAX}
            className="mt-2 w-full rounded-chunky border-2 border-rule-strong bg-surface p-4 font-serif text-base text-ink"
          />
          <p className="mt-2 font-mono text-xs text-ink-soft">
            {titleChars} / {TITLE_MAX}
            {titleChars < TITLE_MIN && ` · ${TITLE_MIN} minimum`}
          </p>
        </>
      )}
      <label htmlFor={`forum-body-${mode}`} className={`${mode === "thread" ? "mt-5" : ""} block text-sm font-bold text-ink`}>
        {mode === "thread" ? "Anything to add (optional)" : "Your answer"}
      </label>
      <textarea id={`forum-body-${mode}`} rows={mode === "thread" ? 4 : 6} value={body} onChange={(e) => setBody(e.target.value)} className={FIELD} />
      <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
        <span className={`font-mono text-xs ${chars > max ? "text-error" : "text-ink-soft"}`}>
          {chars} / {max}
          {mode === "answer" && chars < POST_MIN && ` · ${POST_MIN} minimum`}
        </span>
        {status.kind === "error" && (
          <span role="alert" className="text-sm text-[color:var(--color-error)]">
            {status.message}
          </span>
        )}
        {status.kind === "done" && status.note && <span className="text-sm text-ink-mid">{status.note}</span>}
      </div>
      <div className="mt-5">
        <ChunkyButton school={school} onClick={send} disabled={!canSend} loading={status.kind === "sending"} loadingLabel="Sending…">
          {mode === "thread" ? "Ask" : "Post answer"}
        </ChunkyButton>
      </div>
      <p className="mt-4 max-w-[52ch] text-sm leading-relaxed text-ink-soft">{FORUM_RULES_COPY}</p>
    </div>
  );
}
