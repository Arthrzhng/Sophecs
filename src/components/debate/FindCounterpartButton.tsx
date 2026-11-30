"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { pairWithSample, seekCounterpart } from "@/app/debate/actions";
import { SAMPLE_OFFER, SAMPLE_OFFER_ACTION } from "@/lib/sample";
import { track } from "@/lib/analytics/client";
import { ChunkyButton } from "@/components/daily-path/ChunkyButton";
import { settle } from "@/lib/settle-action";

// Secondary by design: "Answer it" is the main path off a verdict, and the
// revision loop is what brings people back. This is the other thing you can
// do with an argument, not a competing call to action.
export function FindCounterpartButton({
  debateId,
  topicSlug,
  initialSeeking,
  existingExchangeId,
}: {
  debateId: string;
  topicSlug: string;
  initialSeeking: boolean;
  existingExchangeId: string | null;
}) {
  const router = useRouter();
  const [state, setState] = useState<"idle" | "busy" | "waiting" | "error">(
    initialSeeking ? "waiting" : "idle"
  );
  const [sampleBusy, setSampleBusy] = useState(false);
  const [sampleError, setSampleError] = useState<string | null>(null);
  // SAMPLE_REPLIES is written into the build (next.config.ts): with it on,
  // a reader no one is free for may argue against a sample account now.
  const samplesOn = process.env.SAMPLE_REPLIES === "1";

  async function seek() {
    setState("busy");
    track({ name: "counterpart_sought", props: { debate_id: debateId } });
    const result = await settle(seekCounterpart(debateId));
    if (!result.ok) {
      setState("error");
      return;
    }
    if (result.exchangeId) {
      track({
        name: "counterpart_paired",
        props: { exchange_id: result.exchangeId, topic_slug: topicSlug },
      });
      router.push(`/counterpart/${result.exchangeId}`);
      return;
    }
    setState("waiting");
  }

  async function argueWithSample() {
    setSampleBusy(true);
    setSampleError(null);
    const result = await settle(pairWithSample(debateId));
    if (!result.ok) {
      setSampleBusy(false);
      setSampleError(result.error);
      return;
    }
    track({
      name: "counterpart_paired",
      props: { exchange_id: result.exchangeId, topic_slug: topicSlug, with_sample: true },
    });
    router.push(`/counterpart/${result.exchangeId}`);
  }

  if (existingExchangeId) {
    return (
      <a
        href={`/counterpart/${existingExchangeId}`}
        className="text-sm font-medium text-ink-mid underline underline-offset-4 hover:text-ink"
      >
        Open your counterpart exchange
      </a>
    );
  }

  if (state === "waiting") {
    // No count and no ETA: both would be a number that only ever looks
    // discouraging on a product this size.
    if (!samplesOn) return <span className="text-sm text-ink-soft">Waiting for a counterpart</span>;
    return (
      <div>
        <p className="text-sm text-ink-soft">Waiting for a counterpart</p>
        <p className="mt-2 max-w-[52ch] font-sans text-sm text-ink-mid">{SAMPLE_OFFER}</p>
        <ChunkyButton
          tone="paper"
          className="mt-3 border-2 border-rule-strong"
          onClick={argueWithSample}
          disabled={sampleBusy}
        >
          {sampleBusy ? "Pairing…" : SAMPLE_OFFER_ACTION}
        </ChunkyButton>
        {sampleError && <p className="mt-2 max-w-[52ch] text-sm text-ink-mid">{sampleError}</p>}
      </div>
    );
  }

  return (
    <div>
      <ChunkyButton tone="paper" className="border-2 border-rule-strong"
        onClick={seek}
        disabled={state === "busy"}
      >
        {state === "busy" ? "Looking…" : "Find a counterpart"}
      </ChunkyButton>
      <p className="mt-2 font-sans text-sm text-ink-mid max-w-[52ch]">
        Someone who argued this motion from another school will see your argument and answer one
        claim in it. Nobody else sees it. Two replies each, then it closes.
      </p>
      {state === "error" && (
        <p className="mt-2 font-mono text-xs text-error">Couldn&apos;t do that right now.</p>
      )}
    </div>
  );
}
