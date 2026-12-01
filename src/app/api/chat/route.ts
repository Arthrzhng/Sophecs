import { NextResponse } from "next/server";
import { createClient as createSupabaseServerClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { chatReply, chatUnavailable, chatUnavailableMessage, type ChatPageContext } from "@/lib/chat";
import { checkChatMessages } from "@/lib/chat-rules";
import { getMicroLesson } from "@/lib/micro-lessons";
import { getAllModules } from "@/lib/modules";
import { getSchool } from "@/lib/schools";
import { SHOWN_SCHOOL_IDS } from "@/lib/school-registry";
import type { SchoolId } from "@/lib/types";

// The corner chat (Arthur, 2026-12-01). src/lib/chat.ts has the cost and
// the limits; content/prompts/chat.v1.md is what the model is told.
//
// Order of checks: the request's shape, session, the reader's school, then
// everything that can stop a paid call (flag, kill switch, budget, ceiling,
// the reader's 24 hours), then the call. Nothing is stored but the call's
// cost: the conversation lives in the reader's browser and comes back with
// each request.
export const maxDuration = 30;

/** The reading a library page is, by title, or nothing for any other page. */
function contextFor(path: unknown): ChatPageContext {
  if (typeof path !== "string") return {};
  const module_ = /^\/lessons\/modules\/([a-z0-9-]+)$/.exec(path);
  if (module_) {
    const found = getAllModules().find((m) => m.id === module_[1]);
    return found ? { reading: found.title } : {};
  }
  const passage = /^\/lessons\/([a-z0-9-]+)$/.exec(path);
  if (passage) {
    const found = getMicroLesson(passage[1]);
    return found ? { reading: found.title } : {};
  }
  return {};
}

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { messages?: unknown; path?: unknown } | null;
  const messages = checkChatMessages(body?.messages);
  if (!messages) return NextResponse.json({ ok: false, error: "Malformed request." }, { status: 400 });

  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ ok: false, error: "Sign in to talk it through." }, { status: 401 });

  const { data: profile } = await supabase.from("profiles").select("school").eq("id", user.id).maybeSingle();
  const school = (profile?.school as SchoolId | null) ?? null;
  if (!school || !SHOWN_SCHOOL_IDS.includes(school)) {
    return NextResponse.json({ ok: false, error: "Take the quiz first, so the companion knows your school." }, { status: 409 });
  }

  const admin = createAdminClient();
  const unavailable = await chatUnavailable(admin, user.id);
  if (unavailable) {
    return NextResponse.json(
      { ok: false, error: chatUnavailableMessage(unavailable) },
      { status: unavailable === "daily" ? 429 : 503 }
    );
  }

  const result = await chatReply(admin, {
    userId: user.id,
    school: getSchool(school),
    context: contextFor(body?.path),
    messages,
  });
  if (!result.ok) {
    return NextResponse.json(
      { ok: false, error: "The companion could not answer just now. Your message is still here; send it again." },
      { status: 502 }
    );
  }
  return NextResponse.json({ ok: true, reply: result.reply });
}
