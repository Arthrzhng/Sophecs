/**
 * The chat's limits, with nothing server-only in them: the widget shows
 * them and the route enforces them, from one place.
 */

/** Arthur, 2026-12-01: 20 messages a reader in 24 hours. */
export const CHAT_DAILY_MESSAGES = 20;
/** A reader's message, in characters. */
export const CHAT_MAX_MESSAGE_CHARS = 1000;
/** How many of the latest messages the model is sent, which bounds a call's cost. */
export const CHAT_HISTORY_SENT = 12;
/** How many messages a request may carry, and the browser keeps. */
export const CHAT_MAX_MESSAGES = 60;

export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

/**
 * The messages of a request, checked, and cut to the latest
 * CHAT_HISTORY_SENT, which are all the model is sent. Only those are
 * checked: an older message the browser still keeps cannot refuse a new
 * one. The last must be the reader's, and the reader's must be text of a
 * fair length. The assistant's side comes back from the browser too, so
 * it is cut to the same length: a reader could otherwise send a long text
 * as "the assistant". Returns null for anything else.
 */
export function checkChatMessages(value: unknown): ChatMessage[] | null {
  if (!Array.isArray(value) || value.length === 0 || value.length > CHAT_MAX_MESSAGES) return null;
  const out: ChatMessage[] = [];
  for (const item of value.slice(-CHAT_HISTORY_SENT)) {
    if (typeof item !== "object" || item === null) return null;
    const { role, content } = item as { role?: unknown; content?: unknown };
    if (role !== "user" && role !== "assistant") return null;
    if (typeof content !== "string") return null;
    const text = content.trim();
    if (text.length === 0) return null;
    if (role === "user" && text.length > CHAT_MAX_MESSAGE_CHARS) return null;
    out.push({ role, content: text.slice(0, CHAT_MAX_MESSAGE_CHARS) });
  }
  return out[out.length - 1].role === "user" ? out : null;
}

/**
 * Where the corner chat is not drawn. Arguing a motion and replying to a
 * counterpart are the reader's own words, judged or sent to another
 * person, and a helper in the corner of those pages is the wrong offer;
 * the quiz and sign-in have one job each.
 */
export function chatHiddenOn(pathname: string): boolean {
  // /debate itself is the list of motions; a motion's own pages are the
  // ones where the reader argues.
  return /^\/debate\/./.test(pathname) || /^\/(counterpart|quiz|login|auth|styleguide)(\/|$)/.test(pathname);
}

/** The browser's key for a reader's conversation. */
export function chatStorageKey(viewerId: string): string {
  return `chat:v1:${viewerId}`;
}

/**
 * Removes every conversation this browser keeps. Called on sign-out: the
 * computer may be a school's, and what a reader wrote here should not stay
 * readable in its storage after they have left it.
 */
export function clearChatStorage(): void {
  try {
    for (let i = localStorage.length - 1; i >= 0; i -= 1) {
      const key = localStorage.key(i);
      if (key?.startsWith("chat:v1:")) localStorage.removeItem(key);
    }
  } catch {
    // Best-effort.
  }
}
