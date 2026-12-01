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
 * The messages of a request, checked: alternating roles are not required,
 * but the last must be the reader's, each must be text of a fair length,
 * and there must not be too many. Returns null for anything else. The
 * assistant's side comes back from the browser, so it is held to a length
 * too: a reader could otherwise send a long text as "the assistant".
 */
export function checkChatMessages(value: unknown): ChatMessage[] | null {
  if (!Array.isArray(value) || value.length === 0 || value.length > CHAT_MAX_MESSAGES) return null;
  const out: ChatMessage[] = [];
  for (const item of value) {
    if (typeof item !== "object" || item === null) return null;
    const { role, content } = item as { role?: unknown; content?: unknown };
    if (role !== "user" && role !== "assistant") return null;
    if (typeof content !== "string") return null;
    const text = content.trim();
    if (text.length === 0 || text.length > CHAT_MAX_MESSAGE_CHARS) return null;
    out.push({ role, content: text });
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
