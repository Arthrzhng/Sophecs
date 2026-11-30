/**
 * A server action called from the browser can reject instead of returning:
 * the request never arrives, the tab is on a build that has been replaced,
 * or the function crashes before the action runs. A component that only
 * reads `result.ok` then never leaves its pending state, which is how a
 * retrieval prompt sat on "Saving…" in production (2026-11-30).
 *
 * `settle` turns a rejection into the failure every action already
 * returns, so the caller's own error path handles it.
 */
export const ACTION_DID_NOT_ARRIVE = "That didn't go through. Try again.";

export async function settle<T>(call: Promise<T>): Promise<T | { ok: false; error: string }> {
  try {
    return await call;
  } catch {
    return { ok: false, error: ACTION_DID_NOT_ARRIVE };
  }
}
