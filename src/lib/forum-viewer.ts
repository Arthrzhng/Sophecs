import "server-only";
import { createClient as createSupabaseServerClient, isSupabaseConfigured } from "@/lib/supabase/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { isShown } from "@/lib/school-registry";
import type { SchoolId } from "@/lib/types";

/**
 * Who is reading a forum page: their id, and the school they would post
 * under, or null when signed out. A school this build does not show counts
 * as none, as it does when they post (src/lib/forum-data.ts).
 */
export async function forumViewer(admin: SupabaseClient): Promise<{ id: string; school: SchoolId | null } | null> {
  if (!isSupabaseConfigured()) return null;
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;
  const { data } = await admin.from("profiles").select("school").eq("id", user.id).maybeSingle();
  const school = (data?.school as string | null) ?? null;
  return { id: user.id, school: school && isShown(school as SchoolId) ? (school as SchoolId) : null };
}
