"use server";

import { revalidatePath } from "next/cache";
import { createClient as createSupabaseServerClient, isSupabaseConfigured } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { createPost, createThread, forumAvailable, report, type WriteResult } from "@/lib/forum-data";
import { isReportReason } from "@/lib/forum";

// Who is asking, and nothing else: every rule about what they may write is
// in src/lib/forum-data.ts.

async function signedInUserId(): Promise<string | null> {
  if (!isSupabaseConfigured()) return null;
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return user?.id ?? null;
}

const OFF: WriteResult = { ok: false, message: "The forum isn't open." };
const SIGNED_OUT: WriteResult = { ok: false, message: "Sign in to post." };

function asText(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

export async function startThread(title: unknown, body: unknown): Promise<WriteResult> {
  if (!forumAvailable()) return OFF;
  const t = asText(title);
  const b = asText(body) ?? "";
  if (t === null) return { ok: false, message: "Malformed request." };
  const userId = await signedInUserId();
  if (!userId) return SIGNED_OUT;
  const admin = createAdminClient();
  const result = await createThread(admin, userId, { title: t, body: b });
  if (result.ok) revalidatePath("/forum");
  return result;
}

export async function answerThread(threadId: unknown, body: unknown): Promise<WriteResult> {
  if (!forumAvailable()) return OFF;
  const id = asText(threadId);
  const b = asText(body);
  if (id === null || b === null) return { ok: false, message: "Malformed request." };
  const userId = await signedInUserId();
  if (!userId) return SIGNED_OUT;
  const admin = createAdminClient();
  const result = await createPost(admin, userId, { threadId: id, body: b });
  if (result.ok) {
    revalidatePath(`/forum/${id}`);
    revalidatePath("/forum");
  }
  return result;
}

export async function reportForumItem(
  kind: unknown,
  id: unknown,
  reason: unknown
): Promise<{ ok: true } | { ok: false; message: string }> {
  if (!forumAvailable()) return OFF as { ok: false; message: string };
  const itemId = asText(id);
  if ((kind !== "thread" && kind !== "post") || itemId === null || !isReportReason(reason)) {
    return { ok: false, message: "Malformed request." };
  }
  const userId = await signedInUserId();
  if (!userId) return { ok: false, message: "Sign in to report." };
  const admin = createAdminClient();
  return report(admin, userId, { kind, id: itemId, reason });
}
