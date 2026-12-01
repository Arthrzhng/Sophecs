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
  type ChatMessage,
} from "@/lib/chat-rules";

// COST: model=claude-sonnet-5 (the judge's, src/lib/anthropic.ts) | trigger=a signed-in reader sends a
// message in the corner chat | at most in=about 4,500 (the prompt with the school's two passages, about
// 1,500, and CHAT_HISTORY_SENT messages of at most 1,000 characters each) out=MAX_TOKENS 300 |
// est_usd_per_message=0.012 at most, about 0.006 for a short conversation; not yet measured on live calls |
// cap=CHAT_DAILY_MESSAGES a reader in 24 hours | ceiling=CHAT_CEILING_USD a month, inside
// AI_MONTHLY_BUDGET_USD, so the ceiling holds at least 1,250 messages a month | flag=PHILOSOPHY_CHAT
// (build time, next.config.ts) | kill_switch=KILL_SWITCH_JUDGE, which stops all AI (Arthur, 2026-11-09,
// item 23) | logged_to=ai_calls kind='chat' under the reader's user_id (migration 0031) | retries=none.
//
// Arthur, 2026-12-01: "go with your recommendations", which were the
// judge's model, $15 a month, 20 messages a reader a day, signed-in
// readers, conversations kept in the reader's browser only.
//
// The ceiling and the cap are read before each message and are not
// reservations: messages sent at the same moment can each pass, so either
// can be overshot by the calls in flight, about $0.012 each.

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
const TIMEOUT_MS = 25_000;
// A call that timed out may still have been billed: it is logged at its
// most, input at three characters a token and output at MAX_TOKENS.
const CHARS_PER_TOKEN_AT_MOST = 3;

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

export type ChatUnavailable =
  | "off"
  | "paused"
  | "budget"
  | "ceiling"
  | "unread"
  | "daily";

/** This UTC month's spend on the chat, or null when it could not be read. */
export async function chatSpend(admin: SupabaseClient): Promise<number | null> {
  try {
    const { data, error } = await admin.rpc("ai_chat_spend_this_month");
    const total = Number(data);
    if (
      error ||
      data === null ||
      data === undefined ||
      !Number.isFinite(total)
    ) {
      console.error(
        "[chat] the month's spend could not be read:",
        error?.message ?? `got ${String(data)}`,
      );
      return null;
    }
    return total;
  } catch (err) {
    console.error(
      "[chat] the month's spend could not be read:",
      err instanceof Error ? err.message : String(err),
    );
    return null;
  }
}

/**
 * Why the chat cannot answer this reader now, or null when it can. Fails
 * closed: a budget, ceiling or count that cannot be read stops it as one
 * that is reached does. On a database without migration 0031 the spend
 * cannot be read, so the chat answers nobody until it has run.
 */
export async function chatUnavailable(
  admin: SupabaseClient,
  userId: string,
): Promise<ChatUnavailable | null> {
  if (!chatOn()) return "off";
  if (process.env.KILL_SWITCH_JUDGE === "true") return "paused";
  const budget = await budgetState();
  if (budget === "over") return "budget";
  if (budget === "unread") return "unread";
  const spent = await chatSpend(admin);
  if (spent === null) return "unread";
  if (spent >= CHAT_CEILING_USD) return "ceiling";
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const { count, error } = await admin
    .from("ai_calls")
    .select("id", { count: "exact", head: true })
    .eq("kind", "chat")
    .eq("user_id", userId)
    .gte("created_at", since);
  if (error || count === null) {
    console.error(
      "[chat] the reader's messages today could not be counted:",
      error?.message ?? "no count",
    );
    return "unread";
  }
  return count >= CHAT_DAILY_MESSAGES ? "daily" : null;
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

async function logChatCall(
  admin: SupabaseClient,
  userId: string,
  costUsd: number,
  latencyMs: number,
): Promise<boolean> {
  const { error } = await admin.from("ai_calls").insert({
    id: newId(),
    user_id: userId,
    kind: "chat",
    model: CHAT_MODEL,
    cost_usd: costUsd,
    latency_ms: latencyMs,
    debate_id: null,
    prompt_version: CHAT_PROMPT_VERSION,
  });
  if (error)
    console.error("[ai_calls] failed to log a chat call:", error.message);
  return !error;
}

export type ChatResult =
  | { ok: true; reply: string }
  | { ok: false; reason: "failed" };

/**
 * One reply. The caller has checked chatUnavailable. Every call is logged
 * with what it cost, a failed one at its most, so the ceiling, the cap and
 * the budget never miss one.
 */
export async function chatReply(
  admin: SupabaseClient,
  params: {
    userId: string;
    school: SchoolContent;
    context: ChatPageContext;
    messages: ChatMessage[];
  },
): Promise<ChatResult> {
  const system = buildChatSystemPrompt(params.school, params.context);
  const sent = params.messages.slice(-CHAT_HISTORY_SENT);
  // The API wants the first message to be the reader's.
  while (sent.length > 0 && sent[0].role !== "user") sent.shift();
  const inputChars =
    system.length + sent.reduce((n, m) => n + m.content.length, 0);
  const atMost =
    (inputChars / CHARS_PER_TOKEN_AT_MOST) * INPUT_COST_PER_TOKEN +
    MAX_TOKENS * OUTPUT_COST_PER_TOKEN;
  const started = Date.now();
  try {
    const response = await getClient().messages.create(
      { model: CHAT_MODEL, max_tokens: MAX_TOKENS, system, messages: sent },
      { timeout: TIMEOUT_MS, maxRetries: 0 },
    );
    const cost =
      response.usage.input_tokens * INPUT_COST_PER_TOKEN +
      response.usage.output_tokens * OUTPUT_COST_PER_TOKEN;
    const logged = await logChatCall(
      admin,
      params.userId,
      cost,
      Date.now() - started,
    );
    const reply = response.content
      .map((block) => (block.type === "text" ? block.text : ""))
      .join("")
      .trim();
    // An unlogged call is uncounted spend: the reader gets no reply from
    // it, so a database that cannot log cannot be used to spend unseen.
    if (!logged || reply === "") return { ok: false, reason: "failed" };
    return { ok: true, reply };
  } catch (err) {
    console.error(
      "[chat] the model call failed:",
      err instanceof Error ? err.message : String(err),
    );
    await logChatCall(admin, params.userId, atMost, Date.now() - started);
    return { ok: false, reason: "failed" };
  }
}
