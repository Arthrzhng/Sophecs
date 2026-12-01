# Daily path: content and copy

Arthur's answers to `docs/daily-path-plan.md`, plus every piece of text the
restyle needs. Written so no stage has to invent a word. Where the mockup has
a placeholder (`[AXIS 2]`, `Week [N] closes [DAY]`, "Illustrative path"),
the replacement is below. Copy in `code` style is final; text in braces is
filled in at runtime.

General rules for all of it: no emoji, no exclamation marks, numbers in
IBM Plex Mono, philosophy in Spectral. Right and wrong are never shown by
colour alone, and never in green: the only green in the product is Stoic
(`design/tokens.md` §7).

## 1. Decisions on the plan's questions

| Q | Decision |
|---|---|
| Q1 reading check | **Build the graded check as drawn.** The question bank is written and lives in `content/micro/*-before.md` as `reading_check` (see §2). The free-text retrieval prompts stay exactly as they are. |
| Q2 judging paused | **(a) Show the real state.** Locks read the same `KILL_SWITCH_JUDGE` + allowlist check the judge uses, so they lift on their own when judging resumes. Allowlisted users see the full path now. |
| Q3 six steps | Mapping in §3. It no longer needs a client-only "opened" flag for node 1. |
| Q4 streak | Real streak only. The reading celebration never lights the flame. `streak.ts` unchanged. |
| Q5 axes | Three rows: Fidelity, Rigor, Engagement. No fourth. Copy in §6. |
| Q6 school table | **(a) Build it read-only, as the last stage.** No names. Copy in §8. |
| Q7 profile chart | Go. Empty state, not a flat line. Copy in §9. |
| Q8 Today | **(a) `/today`.** `/` stays static. |

## 2. "Check your reading"

### Where the questions live

Each of the six before-lessons now carries two questions under
`reading_check`. Every existing line of those files is unchanged; the block
is appended. Shape (typed as `ReadingCheckQuestion` in
`src/lib/lesson-chunks.ts`, validated at build time, tested in
`tests/reading-check.test.ts`):

```yaml
reading_check:
  - question: >-
      ...
    options:        # exactly 3, each at most 100 characters
      - >-
        ...
    answer: 0       # 0-based index of the right option
    right: >-       # shown under "Exactly."
      ...
    wrong: >-       # shown under "Not quite.", whichever wrong option was picked
      ...
```

Render options in file order. The right answers are already spread across
positions (four each at 1st, 2nd and 3rd), so do not shuffle.

### Where it sits in the flow

After the whole passage, after both typed notes, before `Begin`. The typed
notes stay the "Read the case" step and keep being quoted back above the
editor. The check is a separate, second step. This is why steps 1 and 2 are
now different signals.

### Where results are stored

Nowhere on the server. The score is computed in the browser with
`readingCheckScore` and shown on the celebration. Completion of step 2 is
kept in `localStorage` under `check:${userId}:${topicSlug}` (user-scoped,
like the reading drafts), holding the picks. No migration, no change to
`reading_responses`. Cost: step 2 does not follow a reader across devices.
If that matters later, it is one small table; not now.

Nothing is written until both questions are answered. Leaving the player
by the X or by Escape stores nothing, so an abandoned check is a check not
taken rather than a half-finished one, and step 2 means what it says.

The check gates nothing. A reader who gets both wrong can still argue.

### The player

A full-screen overlay, not a section of the page: a modal `<dialog>`, so it
covers the site header, traps focus inside itself and leaves the page
behind it inert. Three bands, and only the middle one scrolls.

Top: the X, then the progress track alone. The count stays as the track's
accessible name rather than being drawn, which is the one piece of copy here
that only a screen reader gets.

Middle: the question, then the three options. A row is 66px, with a 32px
rounded-square letter badge on the left and a mark column on the right. The
mark column holds a tick on the answer and a cross on a wrong pick, and
keeps its width when empty so checking an answer never reflows the text.

Foot: the feedback, full width.

The passage stays its own earlier step and the progress stays labelled. Both
are recorded decisions; see docs/decisions.md.

### Interface copy

| Element | Copy |
|---|---|
| Step heading | `Check your reading` |
| Overlay, accessible name | `Check your reading` |
| Leave button, accessible name (an X, no visible label) | `Leave lesson` |
| Progress track, accessible name (not drawn) | `Question {n} of 2` |
| Submit button (disabled until an option is picked) | `Check` |
| Feedback heading, right | `Exactly.` |
| Feedback heading, wrong | `Not quite.` |
| Feedback body | the question's `right` or `wrong` text |
| Feedback button, question 1 | `Next question` |
| Feedback button, question 2 | `See how you did` |
| Wrong answer, extra line under the body | `The right answer: {correct option}` |
| Mark column, screen reader only, on the answer | `Correct answer` |
| Mark column, screen reader only, on a wrong pick | `Your answer, wrong` |

Where the X and Escape go: `/today`. Not back to the passage, because the
check is the step and a reader who stops mid-step has stopped for now.

Screen reader: the feedback is announced with its heading, and each marked
row names its mark, so the result is never colour or icon alone.

### Celebration

| Element | Copy |
|---|---|
| Heading, 2 right | `Both right.` |
| Heading, 1 right | `One of two.` |
| Heading, 0 right | `Worth another read.` |
| Tile 1 | `{score}/2` with label `Reading check` |
| Tile 2 | `{n}/2` with label `Notes written` |
| Line under tiles | `Your notes will be waiting above the editor.` |
| Button | `Argue the motion` |
| Secondary link, 0 or 1 right | `Read the passage again` |

No streak tile and no flame on this screen.

## 3. The six steps

| Node | Label | Done when | Source |
|---|---|---|---|
| 1 | `Read the case` | both typed notes saved | `state.read` (server) |
| 2 | `Check your reading` | both questions answered | `localStorage` (§2) |
| 3 | `Argue the motion` | original argument judged | `state.argued` |
| 4 | `Face an objection` | same as 3; the objection arrives with the verdict | `state.argued` |
| 5 | `Revise once` | revision judged | `state.answered` |
| 6 | `Case closed` | same as 5 | `state.closed` |

Node 6 is renamed from "Verdict" because a reader already sees a verdict at
step 3; what step 6 marks is the case closing. Nodes 3 and 4 complete
together, and so do 5 and 6. That is honest: one judged argument produces
both the verdict and the objection. Mockup 05's `Steps 4–5 of 6` heading
stays.

One line under each node (the mockup's small caption):

1. `The passage, and two notes in your own words`
2. `Two questions on what you just read`
3. `Argue from your school. A judge scores it.`
4. `The judge names the objection you left standing`
5. `Answer it. One revision, no effect on your rating.`
6. `Your before and after, side by side`

Node states, as text for screen readers and the bobbing label:

- current: `Up next`
- done: `Done`
- locked by order: `After step {n}`
- locked by judging: `Waiting for judging`

## 4. Today (`/today`)

| Element | Copy |
|---|---|
| Page heading | `Today` |
| Signpost, under the heading | see "Today and Lessons" below |
| Case eyebrow | `This week's motion` |
| Case title | the motion's title from `content/topics` |
| Primary button | `Continue` (or `Start` if nothing is done) |
| All six done | heading `Case closed.`, line `Next week's motion opens on Monday.`, link `Argue another motion` → `/debate` |

### Judging paused (steps 3–6 locked for non-allowlisted readers)

Shown once, under node 2, not on every locked node:

- Title: `Judging is paused.`
- Body: `Judging is paused while we check the quality of the verdicts. You can read the case and check your reading now. The last four steps open when judging resumes.`
- Links: `How the judge works` → `/method`, `Read the lessons` → `/lessons`

The first sentence is the one already on `/debate` and in the editor, word
for word.

### Today and Lessons

Arthur, 2026-12-01: "I want the today vs lessons differentiation to be more
clear in a nice way." The two pages share readings, so each says what it is
and links the other. `src/components/nav/PathOrLibrary.tsx`, under the
heading of `/today` and `/lessons`. The page the reader is on is marked
`You are here` and is not a link; the other's name is underlined.

| Side | Eyebrow | Name | Line |
|---|---|---|---|
| Today | `The weekly path` | `Today` | `One motion a week, in order. You read, argue and answer, and a judge scores it.` |
| Lessons | `The library` | `Lessons` | `The modules and the passages behind each motion, in any order. Nothing here is scored or locked.` |

On `/lessons`, under `Short readings by motion`: `The passage before and the
passage after each motion, which the weekly path takes one motion at a
time.` Not `all`: the view from elsewhere is on Today only.

On `/lessons` a signed-out reader sees `Sign in to start.` in the Today
cell, because Today needs an account and their header has no link to it.

## 5. Today sidebar cards

### Streak card

| State | Number | Line |
|---|---|---|
| judging paused, not allowlisted | hide the number | `Streaks start when judging opens. A day counts when you have an argument judged 40 or more.` |
| 0 | `0` | `Days in a row with a judged argument scoring 40 or more. Nothing happens when it breaks.` |
| 1 | `1` | `Day in a row with a judged argument scoring 40 or more. Resets at midnight UTC.` |
| 2+ | `{n}` | `Days in a row with a judged argument scoring 40 or more. Resets at midnight UTC.` |

Rows 2 to 4 are the existing `StreakBlock` wording; reuse it, do not copy it.

#### The week strip

Seven circles under the number, Monday to Sunday of the current ISO week in
UTC, the same week the weekly motion uses. (The school table counts the
last seven days instead, since Arthur's item 9 of 2026-11-09.) Lit is a
filled disc, unlit an open ring, so the two differ in shape before they
differ in colour.

A day is lit when it falls inside the run of `streak` days ending on
`streak_updated_on`, and only when `streak_updated_on` is today or
yesterday. The count is written opportunistically at judge time and nothing
clears it when a day is missed, so a run that ended earlier than that is
over whatever the number says, and the strip lights nothing. The number
itself is left alone: the rules are in `streak.ts` and this is display.

On the Monday after a live run, nothing is lit. The run is real and the
number still stands, but none of it happened this week.

Hidden whenever the paused line above shows, along with the number.

| Element | Copy |
|---|---|
| Under each circle | `M` `T` `W` `T` `F` `S` `S` (decorative, hidden from assistive technology) |
| Screen reader, a lit day | `{Weekday}, streak day` |
| Screen reader, any other day | `{Weekday}` |

The letters repeat and name nothing on their own, which is why the weekday
is given in full to a screen reader rather than the letter.

### School card

- Eyebrow: `Your school`
- Name: the school name
- Line: the school's `one_line` from `content/schools/`
- Rating: `Rating {elo}`, the reader's own rating from `profiles.elo`,
  rounded. The numeral is mono; the word is not.
- Standing, from the same `rankSchools` the school table uses:

| State | Copy |
|---|---|
| ranked | `{First\|Second\|...\|Sixth} on the table` |
| the school is not ranked: none of its arguments in the table's seven days has a fidelity mark, or, on a SIX_SCHOOLS build, fewer than 20 judged original arguments | `Not ranked yet` |

The place is a word, not `1st`: the rating on the line above is a numeral
set in mono, and two numerals one under the other saying different kinds of
thing read as a table of figures. Ties share a rank and no school can place
below the number of schools shown, three or, on a SIX_SCHOOLS build, six,
so six words cover it.

- Link: `See the school table` → school table

### Lessons card

- Eyebrow: `From the library` (was `Lessons` until 2026-12-01)
- Line under it: `Not a step on this week's path.` Not `apart from this
  week's motion`: a module can prepare the week's motion, and most do.
- Title: the first module in the lessons index's own order that is not
  fully read, so "the next one" means the same thing on both screens.
  Progress is the same `localStorage` mark §10 describes, so the card shows
  the first module as unstarted until the viewer is known.

| State | Line | Button |
|---|---|---|
| started | `Reading {n} of {N}` | `Open lesson` → that module |
| not started | `{N} readings` | `Open lesson` → that module |
| every module read | `All three modules read.` | `Browse lessons` → `/lessons` |

`All three modules read.` counts the three modules that exist, one per
school. A fourth would make the line false, and
`tests/module-readings.test.ts` is where that is caught.

## 6. Verdict and argue: the three axes

Replace `Fidelity to your school`, `[AXIS 2]`, `[AXIS 3]`, `[AXIS 4]` with
three rows. Scores are 0–10, in mono. The composite score out of 100 stays
as the large circle. Descriptions paraphrase `content/prompts/judge.v2.md`;
they do not change it.

| Row | Label | Description (argue screen, and verdict tooltip) |
|---|---|---|
| 1 | `Fidelity to your school` | `Does it reason the way your school reasons, from its own commitments? This counts most.` |
| 2 | `Rigor` | `Clear claims, real support, no unearned leaps.` |
| 3 | `Engagement` | `Does it meet the strongest objection a rival school would raise?` |

Argue screen panel heading: `What the judge looks for`. Link under it:
`Read the full rubric` → `/debate/rubric`.

### The daily call ceiling

Shown on the argue screen when a submission could take a reader past 20
judge calls in 24 hours, retries and failed submissions included (Arthur's
ruling of 2026-11-05 on Checkpoint A, item 6). It can only be reached by
submissions the judge struggled to mark: five arguments at three attempts
each fit under it. Lives in `PAUSE_COPY` in
`src/components/debate/ArgumentEditor.tsx`, reason `call_ceiling`.

| Element | Copy |
|---|---|
| Title | `That is all the judging for today.` |
| Body | `Your arguments today needed more tries than usual to judge, and there is a limit on those too. Your draft stays in this browser; come back tomorrow and send it again.` |

### Judging failed

Shown on the argue screen when a submission ends without a verdict: the
judge's reply failed validation on the first call and on both retries, or
the judge's API failed. Arthur's ruling of 2026-11-03 asked for a clear
"judging failed, this did not use your turn, try again". "Turn" is
"argument" here because the daily-cap notice on the same screen already
calls them that: `That is your last argument for today.` Each claim is
shown only when it is true: the argument is saved on the debate row
before the judge is called, and the judge is not called if that save
fails; a failed submission's calls are taken out of the daily cap, and if
that update fails, the body without the cap sentence is shown instead.
Lives in `src/lib/judging-failed.ts`.

| Element | Copy |
|---|---|
| Title | `Judging failed.` |
| Body | `This did not use one of today's arguments, and your argument is saved. Try again.` |
| Body, when the calls could not be taken out of the cap | `Your argument is saved. Try again.` |
| Button | `Try again` (unchanged) |

If an earlier unjudged try's row cannot be updated with the new text,
nothing is sent to the judge, and the generic error ("The judge could not
be reached." / "Your argument is saved in this browser, so nothing is
lost. Try again in a moment.") carries this detail line: `The new text could not be stored, so nothing was sent to the judge.`

If the daily cap itself cannot be checked, nothing is sent to the judge,
and the generic error ("The judge could not be reached.") carries this
detail line: `The daily limit could not be checked, so nothing was sent to the judge.`
The monthly spending limit the same way, since 2026-11-05: `The spending limit could not be checked, so nothing was sent to the judge.`

### A verdict on a private argument, seen by someone else

Added 2026-11-03, with migration 0018. The judge quotes the argument it
scores, so when the argument is private, everyone but its author sees the
score and the three rows and not the judge's words. The author's own
verdict page is unchanged.

| Where | Copy |
|---|---|
| Page heading, in place of the verdict line | `The verdict on a private argument` |
| "The judge's note", in place of its three paragraphs | `The judge's note can quote the argument, so only the person who wrote it can read it while the argument is private.` |
| The objection left standing, in place of its wording | `The argument left {a/an} {School} objection standing. Its wording can quote the argument, so only the person who wrote it can read it.` ("an" for Ubuntu) |
| Share line | The school's share line without its `The judge's note: {verdict_line}.` sentence |
| A rejected argument, in place of the judge's reason | `The judge set this argument aside without a score. Its reason can quote the argument, so only the person who wrote it can read it.` |
| A revision's note on what changed | Not shown: the note can quote the argument too |

### A revision judged by a newer version of the judge

Added 2026-11-07, by Arthur's Gate 4 ruling (item 5, option (ii)): no
score change is shown where the two verdicts' prompt versions differ.
Where a revision and its first attempt were judged by different versions,
the comparison's heading and its table (first, now, change) are replaced
by one line; the objection's outcome, the judge's note and the link to
the first attempt stay. The share line uses the school's line instead of
`{first score} → {score}`. `/me` lists the revision under its original
without its score (no new copy). On a sample account's page, whose
verdicts come from templates and say so, the line is not shown: two
template rules are not two versions of the judge.

| Where | Copy |
|---|---|
| In place of `Compared with your first attempt` and its table (new) | `The first attempt was judged by an earlier version of the judge, so the two scores are not compared.` |

## 7. Objection and revise (mockup 05)

| Element | Copy |
|---|---|
| Eyebrow | `Steps 4–5 of 6` |
| Heading | `The objection you left standing` |
| Speaker line | `Raised by {rival school}` |
| Lead-in to editor | `Answer it in a revision. You get one, and it does not move your rating.` |
| Submit | `Submit revision` (unchanged from Phase 3) |

## 8. School table

| Element | Copy |
|---|---|
| Nav label | `School table` |
| Heading | `School table` |
| Span | `The last seven days` |
| Intro | `How each school argued over the last seven days. Fidelity is the judge's 0–10 mark for arguing the way the school reasons, averaged across every judged original argument.` |
| Columns | `Rank` · `School` · `Avg fidelity` · `Arguments` · `Joined / left` |
| Joined / left cell | `+{in} / −{out}`; screen reader: `{in} joined, {out} left in the last seven days` |
| Your line heading | `Your seven days` |
| Your line, has argued | `You argued {n} times for {school} in the last seven days.` (`once` when 1) |
| Your line, has not | `You haven't argued for {school} in the last seven days.` |
| Footnote | `Joined and left count people who retook the quiz and changed school. No names are shown, here or anywhere else.` |
| Nothing judged | `No judged arguments in the last seven days. The table fills in as they arrive.` |
| Judging paused | the nothing-judged line, then `Judging is paused while we check the quality of the verdicts.` |
| Sample accounts counted | `Includes sample accounts, run by AI, whose marks are not the judge's.`, linked to the explanation (Arthur, 2026-11-09, item 1) |

Ties share a rank. Rank is by average fidelity, then by number of arguments.
A school with no average has no rank. On a SIX_SCHOOLS build, neither has
one with fewer than 20 judged original arguments in the seven days, and its
row says how many it has, except when nothing was judged, whose own line
says it (`School table, a school not yet ranked`, below).

The table counts the last seven days up to now, not the ISO week (Arthur,
2026-11-09, item 9: "the table counts the last seven days, so all six stay
ranked every day. Update its copy to match."). A week from Monday held too
few arguments early in each week for any school to be ranked; seven days
that roll always hold seven days' worth. The weekly motion and the streak
still run on the ISO week.

Originals only. A revision is a second attempt at the same motion after
feedback and does not move the reader's rating, so it does not move their
school's row either. The verdict says `+1 for the {school} on the table`
only where the same three things hold: original, judged, and inside the
seven days the table counts.

## 9. Profile chart

Replaces the mockup's "Illustrative path".

| Element | Copy |
|---|---|
| Heading | `Where you stand, week by week` |
| Y axis | `Rating` |
| X axis | `Week` |
| Empty | `Your rating appears here after your first judged argument.` |
| One point | show the point, with `One week so far.` |

## 10. Lessons (Stage 5, mockups 07 and 08)

Added after the Stage 5 review, which left three parts of the mockups
unbuilt for want of content or a decision. Both are now supplied.

### Module readings

Each module in `content/modules/` now carries `readings`: a title and the
paragraph each reading starts at. The body is unchanged. Use
`splitModule()` in `src/lib/module-readings.ts`; do not split the body any
other way.

| Module | Readings |
|---|---|
| What is up to us | `The sorting` · `The faculty that judges` · `The motions, and the price` |
| Counting happiness | `Two sovereign masters` · `What counts, and what does not` · `The motions, and the objection` |
| Practical wisdom and the settled state | `Becoming good` · `Practical wisdom` · `The motions, and the weak point` |

One page per module, as now. Each reading is a section with its title as an
h2. The progress track counts readings, and "Reading {n} of {N}" names the
reading in view (scroll position), not a page.

### Module progress

Stored in `localStorage` under `module:${userId}:${moduleId}`, holding the
highest reading reached; for signed-out readers, under
`module:anon:${moduleId}`. Same trade as the reading check: no migration,
does not follow a reader across devices. A reading counts as reached when
its heading has scrolled into view.

| Element | Copy |
|---|---|
| Card count | `{N} readings` |
| Card chip, none reached | `Not started` |
| Card chip, some | `Reading {n} of {N}` |
| Card chip, all | `Read` |
| Reading bar | `Reading {n} of {N}` |
| Card button | `Start` / `Continue` / `Read again` |

### Translator line

Sources may carry `translation` (e.g. `W. D. Ross, 1908`). Where present,
show `Translated by {translation}` under the source line. Where absent,
show nothing; never a placeholder. Today only
`moral-training-before` has one, because it is the only passage that
quotes a translation verbatim and the translation was checked against the
published text. The mockup's "Elizabeth Carter, 1758" does not apply:
`borrowed-judgement-before` does not quote Carter's wording.

### Marked passages and notes

Not built in this restyle. Drop "Your marked passages" and "Add a note"
from the reading page. They need a new table, an RLS policy, a deletion
rule and new privacy copy, which is a feature decision, not a restyle.

## 11. Not changed

`content/topics/`, `content/schools/`, the after-lessons, the retrieval
prompts, the judge prompts, the schema, `streak.ts`, `elo.ts`, the kill
switch, the share card and the footer privacy copy. Module bodies and
micro-lesson bodies are unchanged; Stage 5 content only added fields.

## 12. Phase 3.0 previews (Stage 4 of the brief of 2026-11-03, not live)

Shown only on `/styleguide/phase3`, which is a preview route and a 404 in
production. Written here first, as the brief requires for new UI. None of
it reaches a reader until Stage 5 builds it behind the `SIX_SCHOOLS` flag,
and every line is Arthur's to change at Checkpoint A.

### The map

| Element | Copy |
|---|---|
| Quiz preview caption | `Where this answer moves you` (the brief's words) |
| Profile caption | `Where your answers have put you` |
| Axis, left to right | `Each person on their own` / `People through each other` |
| Axis, bottom to top | `How it turns out` / `Who you are and what you owe` |

The axis names are `docs/quiz-v2.md`'s, and change if that draft does.

### School table, a school not yet ranked

| Element | Copy |
|---|---|
| In place of the rank, on screen | the live table's null glyph, `NOTHING` in `src/components/table/SchoolTable.tsx` |
| In place of the rank, read aloud | `Not ranked yet` (the live table's words) |
| Under the name | `Ranked once it has {N} judged original arguments in the last seven days. It has {n}.` |

{N} is 20, Arthur's ruling (e)5 of 2026-11-05: a school is ranked once it
has 20 judged original arguments in the week, which since his item 9 of
2026-11-09 is the last seven days. `It has`, not `so far`: over seven
days that roll, the count can fall as well as rise. It is `RANK_MIN_ARGUMENTS`
in `src/lib/school-table.ts`, and holds on SIX_SCHOOLS builds, the
question Checkpoint B asked. Whether the live table takes it is Arthur's
to say.

### Today, the view from elsewhere

An optional card after the after-reading, not a seventh step. Shown only
once the reader reaches step 4 (Arthur's ruling (e)6 of 2026-11-05), which
is once they have argued the week's motion.

| Element | Copy |
|---|---|
| Eyebrow | `Optional` |
| Title | `A view from elsewhere` |
| Body | `Another tradition on this week's motion. There is no check, and it is not a step.` |
| Button | `Read it` |
| Label in the lesson player | `A view from elsewhere` |

The passage's own title and source come from its file in `content/micro/`.

### Navigation

The School table link keeps its label, `School table`. The brief of
2026-11-03 (Arthur's instructions, not in the repo) asks for
"a neutral nav icon for School table (the triangle no longer means
anything)"; the header's links carry no icons today, so this would add
one beside the label, and the preview shows candidates for it.

## 13. Navigation, Stage 5 (SIX_SCHOOLS builds)

Arthur's instruction of 2026-11-06: the navigation restructure, behind
`SIX_SCHOOLS`, launching with the six schools. A build without the flag,
production included, keeps the header, footer and pages above unchanged.
Words in `code` are his where he gave them; the rest is marked new, for
his ruling with the screenshots in `docs/gate4.md`.

### Header, signed out

| Element | Copy | Goes to |
|---|---|---|
| Wordmark | `Sophecs` | `/` |
| Links, in order | `Lessons` · `Motions` · `Schools` · `How it works` | `/lessons`, `/debate`, `/schools`, `/how-it-works` |
| Quiet text link, beside the button | `Sign in` | `/login` |
| Primary button | `Take the quiz` | `/quiz` |

`Sign in` is Arthur's ruling of 2026-11-06: "Add a "Sign in" link to the
signed-out header (returning students need it), styled as a quiet text
link beside "Take the quiz". It sits beside the
button where the four links are in the bar; where they are in the
`Menu`, it is the `Menu`'s last item instead (below).

### Header, signed in

| Element | Copy | Goes to |
|---|---|---|
| Wordmark | `Sophecs` | `/today` |
| Links, in order | `Today` · `Motions` · `Lessons` · `Schools` | `/today`, `/debate`, `/lessons`, `/schools` |
| Button | `Me` (set in capitals, as now) | opens the menu below |

The menu under `Me`:

| Item | Goes to |
|---|---|
| `Profile` | `/me` |
| `My debates and challenges` | `/me#challenges`, the profile's pending challenges, with its debate history after them |
| `Classes` | `/me/settings#classes` |
| `Settings` | `/me/settings` |
| `Retake the quiz` | `/quiz` |
| `Sign out` | signs out, then `/` |

Whether a reader is signed in is read from the session cookie by a
script that runs before the page is drawn, so neither set of links
flashes into the other. (Today's header settles its `Me` or `Sign in`
label only once the page's script has run.)

### Mobile

Below 768 pixels the four links collapse into the existing `Menu`
disclosure, in the same order; signed out, `Sign in` follows them,
below a rule. The wordmark and the button (`Take the quiz`, or `Me` and
its menu) stay beside it. (The bar starts at 768 rather than 640 so
that `Sign in` fits beside the button wherever the bar is shown.)

### Schools (`/schools`)

| Element | Copy |
|---|---|
| Page title | `Schools · Sophecs` |
| Description (new) | `Each school's page, and how each argued over the last seven days.` |
| Heading | `Schools` |
| Cards | one per school shown on the build, as the landing page draws them: the school's name, linking to `/s/{school}`, its `one_line` and attribution |
| Below the cards | the school table, with its own copy (section 8), its heading set as a second-level heading |

`/table` redirects here.

### How it works (`/how-it-works`)

The judge's method page (`/method`) and the rubric (`/debate/rubric`)
merged, their text unchanged. New: the description and the contents
line. The title and the heading are his page name, the title in the
site's pattern, as for `/schools`.

| Element | Copy |
|---|---|
| Page title | `How it works · Sophecs` |
| Description (new) | `What the judge scores, the criteria it is given, and what a score does and does not mean.` |
| Heading | `How it works` |
| Contents (new), linking to each section; read aloud as `On this page` (new) | `How the judge works` · `How this was judged` · `Counterpart rules` · `Sample accounts` |
| Sections, with their anchors | `How the judge works` (`#judge`), with `Known limitations`; `How this was judged` (`#rubric`), with its three axes and `What counts as faithful`; `Counterpart rules` (`#counterpart`); `Sample accounts` (`#samples`) |
| Foot | `The criteria the judge is given are published in full, including the fidelity criteria for each school. Read the rubric.` (the method page's closing sentence, its link to `#rubric`), then `Questions or corrections: arthur.rzhang@gmail.com` and `Back to the motions`, as on the two pages now |

The method page's closing sentence stays, by Arthur's ruling of
2026-11-06 ("That transparency is part of the site's credibility"); its
`Read the rubric` leads to the rubric's section on this page.
`/method` redirects here, and keeps its anchor, so `/method#samples` lands
on `#samples`; `/debate/rubric` redirects to `#rubric`. The redirects are
temporary until the launch makes them permanent (308).

Every link elsewhere on the site that led to `/method`, `/debate/rubric` or
`/table` leads, on a flag-on build, straight to the new address: the
verdict's `How this was judged`, the counterpart's rules, the sample
accounts and the school table's links. A link followed inside the site
would otherwise lose its anchor on the redirect.

### Motions

`Debate` becomes `Motions` in the header, the footer and the two debate
pages' titles (`Motions · Sophecs`). The URLs stay `/debate`. The list's
heading already reads `Motions`.

Each motion card in the list gains a link under it:

| Element | Copy | Goes to |
|---|---|---|
| Link (new) | `Exemplars`; read aloud, `Exemplars: {motion title}` | `/debate/{slug}/exemplars` |

It sits under the card, not inside it, because the whole card is already
a link and a link cannot hold another.

### Footer

| Element | Now | With the flag |
|---|---|---|
| The site | `Debate` | `Motions` |
| About | `How the judge works` (`/method`), `The rubric` (`/debate/rubric`) | `How it works` (`/how-it-works`), `The rubric` (`/how-it-works#rubric`) |
| The disclosure's `Read the rubric` | `/debate/rubric` | `/how-it-works#rubric` |

## 14. The corner chat (`PHILOSOPHY_CHAT` builds, 2026-12-01)

`src/components/chat/ChatWidget.tsx`. The panel's wording is the
implementer's; Arthur approved what the model is told (`chat.v1.md`), not
these lines one by one.

| Element | Copy |
|---|---|
| Button | an `AI` mark, then `Think it through`; `Hide` when open |
| The `AI` mark | on the button, beside the panel heading, and above every reply (Arthur, 2026-12-01: the button did not make it obvious that it is an AI) |
| Panel heading | `Think it through` |
| Under the heading | `You are talking to an AI, not a person. It asks you questions. It does not score you or argue to win, and it can be wrong.` |
| Empty | `Say what is on your mind: a question from a reading, something you disagree with, or a decision you are not sure about.` |
| While waiting | `Thinking…` |
| Under the field | `20 messages a day. Kept on this device only.` |
| Over the length | `Keep it under 1000 characters.` |
| Buttons | `Send`, `Clear`, `Close` |
| Failed | `That didn't go through. Try again.` |
| Signed out | `Sign in to talk it through.` |
| No school yet | `Take the quiz first, so the companion knows your school.` |
| The day's messages used | `You've reached today's 20 messages. The conversation is still here tomorrow.` |
| Paused, or a budget reached | `The companion is resting for now. Your conversation is kept on this device.` |
| The model failed | `The companion could not answer just now. Your message is still here; send it again.` |
