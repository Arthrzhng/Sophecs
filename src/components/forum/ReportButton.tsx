"use client";

import { useState } from "react";
import { reportForumItem } from "@/app/forum/actions";
import { REPORT_REASONS, REPORT_REASON_LABELS, type ReportReason } from "@/lib/forum";

/**
 * A quiet "Report" under a post or a question. A <details>, as the sample
 * tag is, so it opens by keyboard and touch with no focus trap; the reason
 * is one tap. Three readers' reports take a post down until someone looks
 * (REPORTS_TO_HIDE), which the reader is not told: they are told only that
 * their report was sent.
 */
export function ReportButton({ kind, id }: { kind: "thread" | "post"; id: string }) {
  const [state, setState] = useState<{ kind: "idle" } | { kind: "sending" } | { kind: "sent" } | { kind: "error"; message: string }>({
    kind: "idle",
  });

  async function send(reason: ReportReason) {
    setState({ kind: "sending" });
    try {
      const result = await reportForumItem(kind, id, reason);
      setState(result.ok ? { kind: "sent" } : { kind: "error", message: result.message });
    } catch {
      setState({ kind: "error", message: "Couldn't send that report. Try again." });
    }
  }

  if (state.kind === "sent") {
    return <p className="text-sm text-ink-soft">Report sent. Thank you.</p>;
  }

  return (
    <details className="group">
      <summary className="inline-flex min-h-11 cursor-pointer list-none items-center text-sm font-semibold text-ink-soft hover:text-ink [&::-webkit-details-marker]:hidden">
        Report
      </summary>
      <div className="mb-2 flex flex-wrap gap-2">
        {REPORT_REASONS.map((reason) => (
          <button
            key={reason}
            type="button"
            disabled={state.kind === "sending"}
            onClick={() => send(reason)}
            className="min-h-11 rounded-control border-2 border-rule px-3 text-sm font-semibold text-ink-mid hover:border-rule-strong hover:text-ink disabled:cursor-not-allowed"
          >
            {REPORT_REASON_LABELS[reason]}
          </button>
        ))}
      </div>
      {state.kind === "error" && (
        <p role="alert" className="text-sm text-[color:var(--color-error)]">
          {state.message}
        </p>
      )}
    </details>
  );
}
