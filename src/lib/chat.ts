import "server-only";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import Anthropic from "@anthropic-ai/sdk";
import type { SupabaseClient } from "@supabase/supabase-js";
import { budgetState } from "@/lib/budget";
import { newId } from "@/lib/ids";
import type { SchoolContent } from "@/lib/schools";
import {
  CHAT_DAILY_MESSAGES,
  CHAT_HISTORY_SENT,
  CHAT_MAX_MESSAGE_CHARS,
  type ChatMessage,
} from "@/lib/chat-rules";

// COST: model=claude-sonnet-5 (the judge's, src/lib/anthropic.ts) | trigger=a signed-in reader sends a
// message in the corner chat | in=the prompt with the school's two passages, about 1,400 tokens, and the
// last CHAT_HISTORY_SENT messages of at most CHAT_MAX_MESSAGE_CHARS characters each: about 3,000 tokens of
// English at its fullest, up to 12,000 of text that takes a token a character | out=MAX_TOKENS 300 |
// est_usd_per_message=about 0.006 for a short conversation in English and 0.012 for a full one; 0.034 is
// the most one can cost, and is what a call is reserved at; not yet measured on live calls |
// cap=CHAT_DAILY_MESSAGES a reader in 24 hours | ceiling=CHAT_CEILING_USD a month, inside
// AI_MONTHLY_BUDGET_USD: at least 440 messages a month were every one at its most, about 2,500 at 0.006 |
// flag=PHILOSOPHY_CHAT (build time, next.config.ts) | kill_switch=KILL_SWITCH_JUDGE, which stops all AI
// (Arthur, 2026-11-09, item 23) | logged_to=ai_calls kind='chat' under the reader's user_id (migration
// 0031) | retries=none.
//
// Arthur, 2026-12-01: "go with your recommendations", which were the
// judge's model, $15 a month, 20 messages a reader a day, signed-in
// readers, conversations kept in the reader's browser only.
//
// The reader's day and the month's ceiling are a reservation, made in the
// database before the call (reserve_chat_call, migration 0031): the call's
// row is written first, at the most the call can cost, under a lock, and
// set to what it did cost afterwards. Messages sent at the same moment are
// counted one after another, so neither limit can be passed by a burst.
// The monthly budget is read before the reservation and is cached for a
// minute (src/lib/budget.ts); the chat's own ceiling is what bounds what
// the chat can add to it.

/** Arthur, 2026-12-01: $15 a month, the shape of the sample replies' ceiling. */
export const CHAT_CEILING_USD = 15;
export const CHAT_PROMPT_VERSION = "chat.v1";
// The judge's model, copied and not imported: src/lib/anthropic.ts reads
// the judge prompt as it loads, and this route should not depend on that
// file. tests/chat.test.ts holds the two equal.
export const CHAT_MODEL = "claude-sonnet-5";

const INPUT_COST_PER_TOKEN = 2 / 1_000_000;
const OUTPUT_COST_PER_TOKEN = 10 / 1_000_000;
const MAX_TOKENS = 300;
// Inside the route's 30-second function with room for the reads before
// the call and the write after it.
const TIMEOUT_MS = 20_000;

/**
 * The most a call with this much input can cost: a token for every
 * character, which no text exceeds, and the whole of MAX_TOKENS out.
 */
export function chatCostAtMost(inputChars: number): number {
  return inputChars * INPUT_COST_PER_TOKEN + MAX_TOKENS * OUTPUT_COST_PER_TOKEN;
}

/** The flag, written into the build as a constant (next.config.ts). */
export function chatOn(): boolean {
  return process.env.PHILOSOPHY_CHAT === "1";
}

let client: Anthropic | null = null;
function getClient(): Anthropic {
  if (!client)
    client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
  return client;
}

let template: string | null = null;
function promptTemplate(): string {
  // Read on the first message, not as the module loads: a missing file
  // then fails one request with a logged error, not every action on the
  // route (the fault of 2026-11-30, next.config.ts).
  template ??= readFileSync(
    join(process.cwd(), "content", "prompts", `${CHAT_PROMPT_VERSION}.md`),
    "utf-8",
  );
  return template;
}

/** What the page the reader is on adds to the prompt. */
export interface ChatPageContext {
  /** The reading the reader has open in the library, by its title. */
  reading?: string;
}

/**
 * The prompt with its five names filled. Each must be in the file exactly
 * once: a name the file lost would send the model a prompt with a hole in
 * it, and that is an error here, not a quiet reply.
 */
export function buildChatSystemPrompt(
  school: SchoolContent,
  context: ChatPageContext,
): string {
  const values: Record<string, string> = {
    SCHOOL_NAME: school.name,
    SCHOOL_ONE_LINE: school.one_line,
    SCHOOL_READ: school.read.trim(),
    SCHOOL_GETS_WRONG: school.gets_wrong.trim(),
    PAGE_CONTEXT: context.reading
      ? `The reader has this reading open in the Sophecs library: "${context.reading}". They may want to talk about it, or about something else.`
      : "The reader has no reading open. Let them choose what to talk about.",
  };
  let out = promptTemplate();
  for (const name of Object.keys(values)) {
    const token = `{{${name}}}`;
    if (out.split(token).length !== 2)
      throw new Error(`${CHAT_PROMPT_VERSION} must name ${token} exactly once`);
  }
  // One pass over the template, so a value that happens to contain a
  // token is not filled in turn.
  out = out.replace(
    /\{\{([A-Z_]+)\}\}/g,
    (whole, name: string) => values[name] ?? whole,
  );
  return out;
}

export type ChatUnavailable = "off" | "paused" | "budget" | "ceiling" | "unread" | "daily";

/**
 * Why the chat cannot answer anyone now, or null when it can, before the
 * reader's own day and the ceiling are looked at (the reservation does
 * that). Fails closed: a budget that cannot be read stops it as one that
 * is spent does.
 */
export async function chatUnavailable(): Promise<ChatUnavailable | null> {
  if (!chatOn()) return "off";
  if (process.env.KILL_SWITCH_JUDGE === "true") return "paused";
  const budget = await budgetState();
  if (budget === "over") return "budget";
  if (budget === "unread") return "unread";
  return null;
}

/** What the reader is told. Never the reason's internals, and no spend. */
export function chatUnavailableMessage(reason: ChatUnavailable): string {
  switch (reason) {
    case "daily":
      return `You've reached today's ${CHAT_DAILY_MESSAGES} messages. The conversation is still here tomorrow.`;
    case "off":
      return "The companion is not switched on.";
    default:
      return "The companion is resting for now. Your conversation is kept on this device.";
  }
}

/**
 * The call's row, written before the call at the most it can cost. "ok"
 * when it was written; "daily" or "ceiling" when a limit has no room; and
 * "unread" when the database could not say, which includes one without
 * migration 0031.
 */
async function reserve(
  admin: SupabaseClient,
  id: string,
  userId: string,
  costAtMost: number
): Promise<"ok" | "daily" | "ceiling" | "unread"> {
  try {
    const { data, error } = await admin.rpc("reserve_chat_call", {
      p_id: id,
      p_user: userId,
      p_daily: CHAT_DAILY_MESSAGES,
      p_ceiling: CHAT_CEILING_USD,
      p_cost: costAtMost,
      p_model: CHAT_MODEL,
      p_prompt_version: CHAT_PROMPT_VERSION,
    });
    if (error || (data !== "ok" && data !== "daily" && data !== "ceiling")) {
      console.error("[chat] a call could not be reserved:", error?.message ?? `got ${String(data)}`);
      return "unread";
    }
    return data;
  } catch (err) {
    console.error("[chat] a call could not be reserved:", err instanceof Error ? err.message : String(err));
    return "unread";
  }
}

/** Sets a reserved row to what its call did. A failure leaves it at its most, which errs toward the limits. */
async function settleChatCall(admin: SupabaseClient, id: string, fields: Record<string, unknown>): Promise<void> {
  const { error } = await admin.from("ai_calls").update(fields).eq("id", id).eq("kind", "chat");
  if (error) console.error("[ai_calls] failed to settle a chat call:", error.message);
}

/**
 * Whether a failed call was certainly not billed: the API answered with a
 * refusal of the request itself (a bad key, a rate limit, an overload).
 * A timeout or a lost connection may have been billed, and is not one.
 */
function notBilled(err: unknown): boolean {
  const status = (err as { status?: unknown } | null)?.status;
  return typeof status === "number" && status >= 400;
}

export type ChatResult =
  | { ok: true; reply: string }
  | { ok: false; reason: "daily" | "ceiling" | "unread" | "failed" };

/**
 * One reply. The caller has checked chatUnavailable. The call is reserved
 * before it is made and settled after, so every paid call is in ai_calls
 * whatever becomes of this request.
 */
export async function chatReply(
  admin: SupabaseClient,
  params: {
    userId: string;
    school: SchoolContent;
    context: ChatPageContext;
    messages: ChatMessage[];
  }
): Promise<ChatResult> {
  const system = buildChatSystemPrompt(params.school, params.context);
  const sent = params.messages.slice(-CHAT_HISTORY_SENT);
  // The API wants the first message to be the reader's.
  while (sent.length > 0 && sent[0].role !== "user") sent.shift();
  const inputChars = system.length + sent.reduce((n, m) => n + m.content.length, 0);

  const id = newId();
  const reserved = await reserve(admin, id, params.userId, chatCostAtMost(inputChars));
  if (reserved !== "ok") return { ok: false, reason: reserved };

  const started = Date.now();
  try {
    const response = await getClient().messages.create(
      { model: CHAT_MODEL, max_tokens: MAX_TOKENS, system, messages: sent },
      { timeout: TIMEOUT_MS, maxRetries: 0 }
    );
    const cost =
      response.usage.input_tokens * INPUT_COST_PER_TOKEN + response.usage.output_tokens * OUTPUT_COST_PER_TOKEN;
    await settleChatCall(admin, id, { cost_usd: cost, latency_ms: Date.now() - started });
    const reply = response.content
      .map((block) => (block.type === "text" ? block.text : ""))
      .join("")
      .trim()
      // The browser sends the conversation back, and a message over the
      // length is refused there: a reply is cut to it here, once.
      .slice(0, CHAT_MAX_MESSAGE_CHARS);
    if (reply === "") return { ok: false, reason: "failed" };
    return { ok: true, reply };
  } catch (err) {
    console.error("[chat] the model call failed:", err instanceof Error ? err.message : String(err));
    // A call the API refused cost nothing and is not one of the reader's
    // messages. Any other failure stays at its most and stays counted.
    if (notBilled(err)) {
      await settleChatCall(admin, id, { cost_usd: 0, latency_ms: Date.now() - started, counts_toward_cap: false });
    } else {
      await settleChatCall(admin, id, { latency_ms: Date.now() - started });
    }
    return { ok: false, reason: "failed" };
  }
}
