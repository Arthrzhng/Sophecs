import Link from "next/link";

/**
 * Today and Lessons, told apart in one place.
 *
 * The two pages share readings: the weekly path on Today walks through
 * passages the Lessons index also lists, and Today's sidebar has a Lessons
 * card. A reader arriving at either could fairly ask whether they are the
 * same thing. This sits under the heading of both and says what each is,
 * with the one the reader is on marked and the other a link.
 *
 * No school colour: neither page belongs to a school, and the day's one
 * coloured action is Start or Continue on the path.
 *
 * Today needs an account and the signed-out header leaves it out (Arthur's
 * navigation of 2026-11-06). The library is public, so its Today cell says
 * so to a signed-out reader, by the same <html data-auth="in"> hint the
 * header draws from (auth-hint.ts), rather than sending them to a sign-in
 * page they were not told about.
 */
const SIGNED_OUT_ONLY = "[html[data-auth=in]_&]:hidden";
const SIDES = {
  today: {
    href: "/today",
    name: "Today",
    kind: "The weekly path",
    line: "One motion a week, in order. You read, argue and answer, and a judge scores it.",
  },
  lessons: {
    href: "/lessons",
    name: "Lessons",
    kind: "The library",
    line: "The modules and the passages behind each motion, in any order. Nothing here is scored or locked.",
  },
} as const;

export function PathOrLibrary({ here }: { here: keyof typeof SIDES }) {
  return (
    <nav aria-label="Today and Lessons" className="mt-4 grid gap-3 sm:grid-cols-2">
      {(Object.keys(SIDES) as (keyof typeof SIDES)[]).map((key) => {
        const side = SIDES[key];
        const body = (
          <>
            <span className="flex flex-wrap items-baseline gap-x-2">
              <span className="text-xs font-extrabold tracking-widest uppercase text-ink-mid">
                {side.kind}
              </span>
              {key === here && (
                <span className="text-xs font-bold text-ink-soft">You are here</span>
              )}
            </span>
            <span
              className={`mt-1 block text-base font-extrabold text-ink ${
                key === here ? "" : "underline underline-offset-4"
              }`}
            >
              {side.name}
            </span>
            <span className="mt-1 block max-w-[44ch] text-sm leading-relaxed text-ink-mid">
              {side.line}
            </span>
            {key === "today" && key !== here && (
              <span className={`mt-1 block text-sm text-ink-soft ${SIGNED_OUT_ONLY}`}>
                Sign in to start.
              </span>
            )}
          </>
        );
        return key === here ? (
          <div
            key={key}
            className="rounded-card border-2 border-rule-strong bg-surface px-5 py-4"
          >
            {body}
          </div>
        ) : (
          <Link
            key={key}
            href={side.href}
            className="block rounded-card border-2 border-rule px-5 py-4 hover:border-rule-strong"
          >
            {body}
          </Link>
        );
      })}
    </nav>
  );
}
