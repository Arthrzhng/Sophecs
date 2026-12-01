"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { shade } from "@/components/daily-path/chunky";
import {
  CHAT_DAILY_MESSAGES,
  CHAT_MAX_MESSAGE_CHARS,
  CHAT_MAX_MESSAGES,
  chatHiddenOn,
  chatStorageKey,
  type ChatMessage,
} from "@/lib/chat-rules";

/**
 * The corner chat (Arthur, 2026-12-01: "in the corner of lessons or of the
 * pages as like a floating little chatbot").
 *
 * A button in the bottom corner that opens a small panel. What the model
 * is told is content/prompts/chat.v1.md: it asks questions that send the
 * reader back to their own experience, and it neither scores nor argues.
 * The panel says it is an AI before a word is typed.
 *
 * Signed-in readers only, since every message is a paid call counted
 * against the reader (src/lib/chat.ts). The button is drawn by the same
 * <html data-auth="in"> hint the header uses, so a static page stays
 * static; the route is what enforces it.
 *
 * The conversation is kept in this browser, under the reader's id, and
 * nowhere else: the server stores what a call cost and not what was said.
 * "Clear" removes it, and so does signing out (clearChatStorage).
 *
 * The data-auth hint is set on SIX_SCHOOLS builds only (src/app/layout.tsx),
 * so on a build without that flag the button is never drawn.
 */
const SIGNED_IN_ONLY = "hidden [html[data-auth=in]_&]:block";
const FAILED = "That didn't go through. Try again.";

/**
 * The mark that this is an AI, on the button, the panel's heading and
 * every reply (Arthur, 2026-12-01: the button "doesn't make it obvious
 * that it is an AI"). A reader should not have to open the panel, or read
 * its small print, to know what they are talking to.
 */
function AiMark({ onDark = false }: { onDark?: boolean }) {
  return (
    // Hidden from a screen reader, which is told in words beside each use:
    // "AI" run into the next word is read as one.
    <span
      aria-hidden="true"
      className={`inline-flex items-center rounded-badge px-2 text-xs font-extrabold tracking-widest ${
        onDark ? "bg-paper text-ink" : "bg-ink text-paper"
      }`}
    >
      AI
    </span>
  );
}

function load(viewerId: string): ChatMessage[] {
  try {
    const raw = localStorage.getItem(chatStorageKey(viewerId));
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (m): m is ChatMessage =>
        typeof m === "object" &&
        m !== null &&
        (m.role === "user" || m.role === "assistant") &&
        typeof m.content === "string"
    );
  } catch {
    return [];
  }
}

export function ChatWidget() {
  const pathname = usePathname() ?? "/";
  const [open, setOpen] = useState(false);
  // Who the conversation belongs to: null until it is known, "anon" for no
  // one. Worked out when the panel is first opened and not before, so a
  // page that never opens it never fetches the auth client (67 kB, see
  // useViewerId, which the lesson pages use and this does not).
  const [viewerId, setViewerId] = useState<string | null>(null);
  const asked = useRef(false);
  const toggle = useRef<HTMLButtonElement>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);

  const signedIn = viewerId !== null && viewerId !== "anon";

  // One reader's conversation is never drawn for another on a shared
  // computer: it is read once the viewer is known, by their id.
  useEffect(() => {
    setMessages(signedIn && viewerId ? load(viewerId) : []);
  }, [signedIn, viewerId]);

  useEffect(() => {
    if (!open) return;
    end.current?.scrollIntoView({ block: "end" });
  }, [open, messages, sending]);

  useEffect(() => {
    if (!open) return;
    field.current?.focus();
    if (asked.current) return;
    asked.current = true;
    let live = true;
    import("@/lib/supabase/client")
      .then(({ createClient }) => createClient().auth.getSession())
      .then(({ data }) => {
        if (live) setViewerId(data.session?.user?.id ?? "anon");
      })
      .catch(() => {
        if (live) setViewerId("anon");
      });
    return () => {
      live = false;
    };
  }, [open]);

  function close() {
    setOpen(false);
    // Back to where the keyboard was before the panel took it.
    toggle.current?.focus();
  }

  useEffect(() => {
    if (!open) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") close();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  if (chatHiddenOn(pathname)) return null;

  function keep(next: ChatMessage[]) {
    // The oldest go first, so the store never outgrows what a request may carry.
    const kept = next.slice(-CHAT_MAX_MESSAGES);
    setMessages(kept);
    if (!viewerId) return;
    try {
      localStorage.setItem(chatStorageKey(viewerId), JSON.stringify(kept));
    } catch {
      // Best-effort: the conversation still shows until the page is left.
    }
  }

  async function send() {
    const text = draft.trim();
    if (!text || sending || text.length > CHAT_MAX_MESSAGE_CHARS) return;
    // Still finding out who this is: the field waits, and says nothing wrong.
    if (viewerId === null) return;
    if (!signedIn) {
      setError("Sign in to talk it through.");
      return;
    }
    const next: ChatMessage[] = [...messages, { role: "user", content: text }];
    keep(next);
    setDraft("");
    setSending(true);
    setError(null);
    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ messages: next, path: pathname }),
      });
      const result = (await response.json().catch(() => null)) as
        | { ok: true; reply: string }
        | { ok: false; error?: string }
        | null;
      if (result?.ok) {
        keep([...next, { role: "assistant", content: result.reply }]);
      } else {
        // Unsent: the message goes back into the field, so "send it again"
        // is one press and the conversation does not carry it twice.
        keep(messages);
        setDraft(text);
        setError(result?.error ?? FAILED);
      }
    } catch {
      keep(messages);
      setDraft(text);
      setError(FAILED);
    } finally {
      setSending(false);
    }
  }

  function clear() {
    keep([]);
    setError(null);
  }

  const tooLong = draft.trim().length > CHAT_MAX_MESSAGE_CHARS;

  return (
    <div className={`${SIGNED_IN_ONLY} print:hidden`}>
      {open && (
        <section
          role="dialog"
          aria-label="Think it through with an AI"
          className="chunky fixed inset-x-3 bottom-20 z-40 flex max-h-[70vh] flex-col rounded-panel border-2 border-rule-strong bg-surface sm:inset-x-auto sm:right-5 sm:w-96"
          style={shade("var(--color-rule-strong)")}
        >
          <header className="flex items-start justify-between gap-3 border-b-2 border-rule px-4 py-3">
            <div>
              <p className="flex items-center gap-2 text-base font-extrabold text-ink">
                <AiMark />
                <span className="sr-only">AI: </span>
                Think it through
              </p>
              <p className="mt-1 text-xs leading-relaxed text-ink-mid">
                You are talking to an AI, not a person. It asks you questions. It does not score
                you or argue to win, and it can be wrong.
              </p>
            </div>
            <button
              type="button"
              onClick={close}
              className="inline-flex min-h-11 items-center px-2 text-sm font-bold text-ink-mid underline underline-offset-4"
            >
              Close
            </button>
          </header>

          <div className="min-h-32 flex-1 overflow-y-auto px-4 py-3" aria-live="polite">
            {messages.length === 0 && (
              <p className="font-serif text-base leading-relaxed text-ink-mid">
                Say what is on your mind: a question from a reading, something you disagree with,
                or a decision you are not sure about.
              </p>
            )}
            <ul className="flex flex-col gap-3">
              {messages.map((m, i) => (
                <li
                  key={i}
                  className={
                    m.role === "user"
                      ? "ml-8 rounded-card border-2 border-rule bg-paper px-3 py-2"
                      : "mr-8"
                  }
                >
                  {m.role === "user" ? (
                    <span className="sr-only">You: </span>
                  ) : (
                    <span className="mb-1 block">
                      <AiMark />
                      <span className="sr-only">The AI says: </span>
                    </span>
                  )}
                  <span
                    className={`whitespace-pre-wrap text-base leading-relaxed text-ink ${
                      m.role === "assistant" ? "font-serif" : ""
                    }`}
                  >
                    {m.content}
                  </span>
                </li>
              ))}
            </ul>
            {sending && <p className="mt-3 font-mono text-xs text-ink-soft">Thinking…</p>}
            {error && (
              <p role="status" className="mt-3 font-mono text-xs text-error">
                {error}
              </p>
            )}
            <div ref={end} />
          </div>

          <form
            className="border-t-2 border-rule px-4 py-3"
            onSubmit={(event) => {
              event.preventDefault();
              void send();
            }}
          >
            <label htmlFor="chat-message" className="sr-only">
              Your message
            </label>
            <textarea
              id="chat-message"
              ref={field}
              rows={2}
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={(event) => {
                // Not while an input method is composing: Enter there
                // chooses a character, it does not send.
                if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  void send();
                }
              }}
              className="w-full resize-none rounded-control border border-rule bg-surface p-3 font-serif text-base leading-relaxed"
            />
            <div className="mt-2 flex items-center justify-between gap-3">
              <span className="text-xs text-ink-soft">
                {tooLong
                  ? `Keep it under ${CHAT_MAX_MESSAGE_CHARS} characters.`
                  : `${CHAT_DAILY_MESSAGES} messages a day. Kept on this device only.`}
              </span>
              <span className="flex items-center gap-3">
                {messages.length > 0 && (
                  <button
                    type="button"
                    disabled={sending}
                    onClick={clear}
                    className="inline-flex min-h-11 items-center text-sm font-bold text-ink-mid underline underline-offset-4"
                  >
                    Clear
                  </button>
                )}
                <button
                  type="submit"
                  disabled={sending || tooLong || draft.trim() === ""}
                  className="inline-flex min-h-11 items-center rounded-chunky border-2 border-ink bg-ink px-4 text-sm font-extrabold tracking-wide uppercase text-paper disabled:opacity-50"
                >
                  Send
                </button>
              </span>
            </div>
          </form>
        </section>
      )}

      <button
        type="button"
        ref={toggle}
        aria-expanded={open}
        onClick={() => (open ? close() : setOpen(true))}
        className="fixed bottom-5 right-5 z-40 inline-flex min-h-12 items-center gap-2 rounded-full border-2 border-ink bg-ink px-5 text-sm font-extrabold tracking-wide uppercase text-paper"
      >
        <AiMark onDark />
        <span className="sr-only">{open ? "AI chat: " : "AI: "}</span>
        {open ? "Hide" : "Think it through"}
      </button>
    </div>
  );
}
