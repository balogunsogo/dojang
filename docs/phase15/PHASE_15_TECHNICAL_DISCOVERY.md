# DOJANG Phase 15 — Advanced Training: Technical Discovery

Dec 7, 2026 · @Oluwasogo

## Summary

Phase 15 should add **three advanced drills, each with three difficulty tiers**: Read and defend (reaction), Find the opening (timing and precision) and Counter the recovery (counterattack). They run on the existing combat engine, partner slot, coach, summary and replay pipeline. The only new mechanic is a small scripted partner with readable cues and openings.

What stays untouched:

- The nine existing activities, their ids, and the belt requirements that reference them.
- Scoring, move frame data, `AIController` and multiplayer.
- Achievements, the server schema and the cloud event kinds.

One `training.finished` event per run carries the result, so Phase 14 deduplication works as it does today. Guests can play everything, with no lock states.

This is the minimum that trains something new. Reaction tests reading an attack under time pressure. Timing tests hitting a closing window on the right target. Counter tests using the defender's frame advantage after a block or an evade. Each drill is one family. More activities can come later if playtests show a gap.

Inspected at `main` 2f1c71b (Phase 14 merge, PR #30). No production code was changed.

## Approved decisions

The direction was approved on review, with these decisions. They override anything else in this doc.

| Topic | Decision |
| --- | --- |
| Progress | The nine existing activities and their "x / 9" completion count stay exactly as they are. Advanced training is a separate section that tracks **drills completed (0 / 3)** and **tiers passed (0 / 9)**. Passing Steady completes a drill. Sharp and Fight Pace are further mastery. |
| Belts | Advanced training is never a belt requirement. `BELT_REQUIREMENTS` is unchanged. |
| Achievements | The existing 17 stay unchanged. Phase 15 adds no achievements. |
| Timing | One provisional timing table for keyboard, controller and touch. It is confirmed on a physical phone. Any change for touch must come from measured playtest data, and only partner-side values (cue lead, window, cover delay) may change. Combat frame data never changes. |
| Tier names | **Steady**, **Sharp**, **Fight Pace**, used the same way in all three drills, in the code (`tier: 1 \| 2 \| 3`) and in all copy. |
| Audio cues | Yes. Reuse existing sounds on the SFX channel and respect the mute and volume settings. Every visual cue works on its own with sound off. A feint and a real attack have identical initial cues, in sound and visuals. |
| Scope | No new screens, pop-ups or design-system additions unless genuinely necessary. All drills stay open to guests. Training should be instructive and enjoyable, not just a reflex test. |
| Testing | Each step runs targeted tests for new behaviour plus the critical regressions. The full suite runs at the release gate (15.4), not at every step. |

## What exists today

Training is already a thin layer over the real match simulation. Valid in training means valid in Competitive, because `TrainingRules.judgeContact` calls the same `validateContact`. That is the foundation to keep.

| Area | File | What it does now | Relevance to Phase 15 |
| --- | --- | --- | --- |
| Activities | `training/activities.ts` | 9 activities, of 3 kinds (practice, challenge, drill). Partner behaviour is `still`, `moving` or `attacking`. Ids are stable, and belts reference them. | Add the new activities at the end of the list. Existing ids are unchanged. |
| Controller | `training/TrainingController.ts` | Reads `attack`, `hit` (`valid`, `zone`, `reason`), `whiff` and `block` events each tick. Counts attempts, hits and combos. Runs the drill step machine with a `window`. Scripts the partner in `partnerIntent()`, seeded with `createRng(7)`. | Main extension point. Partner scripting already lives here. |
| Partner (attacking) | same | Walks to 1.15 m. Throws a body front kick every 120–170 ticks, with no tell. | Too predictable for reaction work, and gives no read. |
| Rules | `training/TrainingRules.ts` | No health, no points, no round end. The clock is topped up. | Reuse as is. |
| Coach | `training/Coach.ts` | Deterministic. Shows one tip at a time from feedback codes. Has cooldowns and a repeat cap, never interrupts mid-technique, and phrases each tip for keyboard, gamepad, compact or classic touch. | Reuse. Add tips for the new feedback codes. |
| Combat | `combat/CombatWorld.ts`, `Fighter.ts`, `moves.ts` | 60 Hz fixed tick. Guard is instant from idle and arc-based (no height). Inputs buffer for 10 ticks. Hitstop is 5 ticks on a hit and 3 on a block. | Frame data sets the counter windows (table below). Nothing here changes. |
| Recording | `progress/progress.ts › recordTraining` | Per-activity record: completions, attempts, best accuracy (counted only on a completed run with 5 or more attempts), best score, best time, best combo. Landed hits add to `landed`. | Records are keyed by any string, so new ids need no schema change. |
| Phase 14 events | `profile/types.ts`, `fold.ts`, `store/useGameStore.ts` | `finishTraining` commits one `training.finished` event (uuid) with the full `TrainingResult`. `fold` replays it through `recordTraining`. The server accepts any jsonb payload for that kind. | Extra result fields can be optional and tolerated by older clients. No migration. |
| Mastery | `profile/mastery.ts` | Per technique: training `landed` plus match `landed`, with thresholds 25, 100 and 250. | Valid hits in the new drills count toward mastery, as in existing drills. |
| Achievements | `profile/achievements.ts` | 17 pure rules. Training rules read `completed` and `bestAccuracy` for the four target challenges, the three combos and `block-counter` only. | Untouched by the new ids. `stats.counters` is match-only. |
| Replay | `replay/recorder.ts`, `highlights.ts` | Training feedback code `rep` adds +22 to a highlight candidate, labelled "Training combination". `ReplayMeta.mode` can be `training`. Frames are world-state rows, so replays never re-simulate. | Add two highlight codes. Add an optional `activity` field to the meta. The format is unchanged. |
| UI | `ui/Menu.tsx › TrainingSelect`, `ui/Training.tsx` | Activities are grouped by kind in an `OptionGroup`, with a detail column. The HUD has a title, goal, clock, accuracy, a hint line, the coach tip and toasts. The summary uses `dl.facts`, a tip, belt requirements and replay. | Add one group and a tier control. The HUD and summary need new lines, not new layouts. |
| Progress screen | `ui/progress/ProgressScreen.tsx` | Shows "x / `ACTIVITIES.length`" activities completed. | Stays "x / 9" over core activities. Advanced training gets its own 0 / 3 drills and 0 / 9 tiers. |

Partner front kicks reach contact 10 ticks (167 ms) after the attack starts. `AIController` notes that this cannot be blocked on reaction alone. Reaction drills therefore need a readable cue before the attack, not faster reflexes.

**Frame advantage after a blocked body kick.** The counter windows are built on these numbers. Advantage is the attacker's remaining ticks after contact (the rest of active plus recovery) minus the defender's blockstun. Hitstop freezes both fighters.

| Partner technique | Startup | Recovery | Blockstun | Defender advantage |
| --- | --- | --- | --- | --- |
| Front kick | 10 | 16 | 10 | about 9 ticks (150 ms) |
| Roundhouse | 11 | 17 | 11 | about 9 ticks |
| Side kick | 14 | 21 | 13 | about 12 ticks |
| Lead roundhouse | 7 | 14 | 9 | about 7 ticks |

The player's fastest counters are the punch (startup 6), lead roundhouse (7), lead front kick (8) and lead side kick (9). Because input buffers for 10 ticks, a counter pressed during blockstun starts on the first free tick. This is the real punish skill the counter drill trains.

## Proposed drills

There are three drills, one per family. Each has three tiers, and each run is a fixed number of attempts with a pass mark. The partner is scripted and seeded, so a run at a given tier is reproducible in tests. Every value below is an initial tuning constant in one table in code, to be confirmed in playtest.

**Shared rules**

- **Cue (the tell).** Before every attack, feint or opening, the partner drops its guard and takes a half step in, using existing footwork. No new animation is needed. Steady adds the cue ring.
- **Audio cue.** The tell plays the existing `tock` together with the partner's own `mat` footstep, on the SFX channel. It is silent when muted and follows the SFX volume. Sound is never required, because the visual tell carries the same information.
- **Feints.** At Fight Pace, a feint is indistinguishable from a real attack at the start, in timing, posture, ring and sound. It differs only in that no technique follows. A unit test asserts the first 12 cue ticks are identical.
- **No guard camping.** A defence counts only if the player's guard was *down* when the cue started. Holding guard all the time blocks the attack but scores "Guard held".
- **Outcomes, not just hits.** Each attempt resolves to one named outcome. That outcome drives the toast, the coach tip, the summary breakdown and the replay highlight.
- **Instructive first.** Steady is a teaching pace: slow cues, the ring, and the coach explaining each failed outcome. Sharp builds habit. Fight Pace is the test. The summary always gives one specific next step, not just a score.
- **Mastery.** Valid hits add to `landed`, as in existing drills. Blocks and evades do not.

### Read and defend (Reaction)

The partner throws real attacks after a cue. The player blocks (raises guard after the cue) or evades (moves so the attack whiffs).

| Tier | Attacks | Cue lead before the attack starts | Partner techniques | Feints | Pass |
| --- | --- | --- | --- | --- | --- |
| 1 | 10 | 45 ticks (contact about 920 ms after the cue) | Front kick, body | none | 8 / 10 |
| 2 | 10 | 24 ticks (about 570 ms) | Front, roundhouse, body | none | 8 / 10 |
| 3 | 12 | 12 ticks (about 370–420 ms) | Front, roundhouse, lead roundhouse, body and head | 25%: a cue with no attack | 9 / 12 |

Outcomes: **Read** (block or whiff with guard down at the cue), **Guard held**, **Late** (the partner's hit landed), **Bit the feint** (tier 3: guard still up at the next cue).

Reaction time is the guard-raise tick minus the cue tick, for blocks only.

```latex
\text{score} = \operatorname{round}\left(100 \cdot \frac{\text{reads}}{N}\right) \qquad \text{median RT} = \operatorname{median}\left((t_{guard} - t_{cue}) \cdot \tfrac{1000}{60}\right)\ \text{ms}
```

### Find the opening (Timing and precision)

The partner guards. At irregular intervals (1.2–2.4 s) it opens for a window W and lights the target zone. The player lands a valid kick on that zone before the guard comes back. A kick thrown early is blocked by the real guard.

| Tier | Openings | Window W | Zone | Partner | Pass |
| --- | --- | --- | --- | --- | --- |
| 1 | 8 | 60 ticks (1.0 s) | Body | Still | 6 / 8 |
| 2 | 8 | 42 ticks (0.7 s) | Body or head, random | Still | 6 / 8 |
| 3 | 10 | 30 ticks (0.5 s) | Body or head, random; ring appears only at opening | Circles (existing `moving` script) | 8 / 10 |

Outcomes: **Sharp** (valid hit on the right zone in the first half of W), **Clean** (in the second half), **Early** (blocked before the opening), **Wrong target**, **No point** (an invalid contact, with the existing reason text), **Missed** (W closed).

Here d is the contact tick minus the opening tick.

```latex
p_i = \begin{cases} 0.6 + 0.4\left(1 - \dfrac{d_i}{W}\right) & \text{valid hit, right zone, } d_i \le W \\ 0 & \text{otherwise} \end{cases} \qquad \text{score} = \operatorname{round}\left(100 \cdot \frac{\sum p_i}{N}\right)
```

Passing counts clean or sharp openings. The score rewards speed within the window.

### Counter the recovery (Counterattack)

The partner attacks after a cue. The player defends (block or evade), then must land a valid hit before the partner *covers*. The partner covers by re-raising its guard after its own recovery ends, plus a tier delay. Unlike `block-counter` (any kick within 1.4 s, unchanged), the window here comes from real frame advantage.

| Tier | Attacks | Partner techniques | Cover delay after the partner recovers | Defence allowed | Pass |
| --- | --- | --- | --- | --- | --- |
| 1 | 8 | Front kick, body | 36 ticks (0.6 s): any counter lands | Block or evade | 6 / 8 |
| 2 | 8 | Front, roundhouse | 12 ticks (0.2 s): fast rear kicks or lead kicks | Block or evade | 6 / 8 |
| 3 | 10 | Front, roundhouse, side, lead roundhouse; body and head | 0: a true punish, needing a buffered fast technique (see the frame table) | Block or evade | 8 / 10 |

Outcomes: **Counter** (defended, then a valid hit before cover), **Late** (the counter was blocked by the cover, or no hit before it), **Jumped in** (the player attacked before the partner did), **Not defended** (the partner's hit landed), **No point**.

Counter gap is the hit tick minus the tick the player became actionable after the defence.

```latex
\text{score} = \operatorname{round}\left(100 \cdot \frac{\text{counters}}{N}\right) \qquad \text{median gap} = \operatorname{median}\left((t_{hit} - t_{free}) \cdot \tfrac{1000}{60}\right)\ \text{ms}
```

### Difficulty progression

- The tiers are named **Steady (1)**, **Sharp (2)** and **Fight Pace (3)** in every drill. The tables above use 1, 2 and 3 for brevity.
- Every tier is open to everyone, guests included. Nothing is locked.
- The menu pre-selects the **recommended tier**: the highest tier passed plus one, capped at Fight Pace.
- Passing Steady completes the drill and counts toward **0 / 3 drills**. Each tier passed counts toward **0 / 9 tiers**. Neither count touches the core 9 / 9, belts or achievements.
- There is no auto-scaling within a run, so a score always means the same thing.

### Feedback

- **Live (HUD).** A progress line such as "Read 6 / 10" or "Opening 3 / 8", and the tier name beside the drill title. Each outcome shows once as an existing toast (good or miss tone). Hits and blocks already have their existing sounds. Outcomes add no new sounds.
- **Coach.** New codes `read`, `held`, `late`, `feint`, `early`, `sharp`, `clean`, `counter`, `jumped`, `cover`. The tips are corrective and scheme-aware. Examples: "You had guard up before the tell. Drop it, watch the hip, then block." "Pre-press the counter while you're still in blockstun: it starts the first moment you can move." The existing priority, cooldown and repeat rules apply unchanged.
- **Summary.** Score, pass or fail, and the outcome breakdown as counts. Also the median reaction time or counter gap, the best for this tier, and a one-line next step chosen from the most frequent failing outcome. A pass plays the existing `chime`. Next tier is offered when the current tier was passed.

## Implementation architecture

There is one new module, `training/partner.ts`. Every other change extends an existing file at its current extension point. The combat engine, rules, AI and netplay are not touched.

&#91;embedded content: Phase 15 architecture · 1 new module, 6 extended, engine unchanged\]

The partner script turns the tier table into a seeded schedule. The controller judges each attempt from engine events against that schedule. Results leave through the same event, replay and UI paths that the nine existing activities use.

**Reused as is:** `CombatWorld`, `Fighter`, `moves.ts` frame data, `TrainingRules` validation, real guard and whiff, `GameSession` training wiring, `Effects.setTarget` ring, toasts, `commitEvent`, the `fold` and sync pipeline, `ReplayRecorder` and exporter, and the kit components.

**New mechanics (all inside training):**

- **`PartnerScript`** (`training/partner.ts`). A per-tick state machine: `wait → cue → attack | open | feint → cover → wait`. It is seeded from `createRng`, outputs a `FighterIntent` through the existing `partnerIntent()` slot, and exposes `cueTick`, `openTick`, `zone` and `coverTick`. The existing `still`, `moving` and `attacking` behaviours stay where they are.
- **Outcome judging** in `TrainingController`: one resolved outcome per attempt (enum per drill). It uses the partner snapshot taken before `world.step`, and the player's guard transitions read from `fighters[0].state`.
- **Tier windows** as data: `TIERS[drill][tier] = { attempts, pass, cueLead, window, cover, techniques, zones, feint, moving }`.

**Data model** (all additive):

```ts
// activities.ts
export type ActivityKind = 'practice' | 'challenge' | 'drill' | 'advanced';
interface Activity { /* existing fields */ family?: 'reaction' | 'timing' | 'counter'; tiers?: 3 }

// progress.ts: TrainingResult gains optional fields only
interface TrainingResult { /* existing */ tier?: 1 | 2 | 3; outcomes?: Record<string, number>; medianMs?: number }
// ActivityRecord gains one optional field, filled by migrate() field by field
interface ActivityRecord { /* existing */ bestMs?: number }
```

- A run reports `activity: 'react-defend/2'`, the base id plus the tier. `recordTraining` then stores a per-tier record with no code change to its shape. `completed` gains the per-tier key.
- **Separate counts.** Add `CORE_ACTIVITIES = ACTIVITIES.filter(a => a.kind !== 'advanced')`. Every existing "x / 9" use switches to it: `ProgressScreen` (2 places) and the summary's "Next" after `block-counter`, which stays on the core list. A new helper `advancedProgress(p)` returns `{ drills: 0..3, tiers: 0..9 }`. A drill counts once its Steady key is in `completed`, and a tier counts once its own key is.
- `recommendedActivity` keeps preferring the belt path and core activities. Advanced drills are never auto-recommended over an unfinished core activity.
- `score` is the 0–100 drill score. `accuracy` is passes over attempts. `bestAccuracy` and `bestTime` keep their meanings for existing activities and are not shown for advanced ones.
- Because totals are always refolded from events, adding `bestMs` is safe. Older clients simply don't compute it.

**Progression and cloud.**

- There are no new event kinds and no server migration. The `kind` check constraint already allows `training.finished`, and `payload` is jsonb.
- Dedupe is unchanged: one uuid per run, guarded by `trainingReported`. Guests write the same event to per-owner local storage. On sign-in, the Phase 14 merge carries it like any other training event.
- Achievements are untouched. The new ids do not appear in any rule. Belt requirements are untouched.
- Mastery: valid hits in the new drills add to `landed`, which is the existing behaviour for every training activity.

**Replay.**

- `recorder.training(code)` treats `counter` and `sharp` like `rep` (+22). Labels are "Counterattack" and "Clean opening".
- `ReplayMeta.activity?` is optional and used only for the replay title. Replay rows and the format version are unchanged.

## Design work needed

All of it fits existing patterns in `docs/DESIGN_SYSTEM.md` and `kit.tsx`. The rule stands: no new cards, badges, chips, pills, tooltips or modals. Each item needs boards at 1440×900, 1024×68, 844×390, 740×360 and 390×844, with keyboard, gamepad and touch focus states, and reduced motion.

| # | Screen or element | What Design decides | Built from |
| --- | --- | --- | --- |
| 1 | Training select: "Advanced training" group | Group label and the three rows (title, one-line objective, tiers passed as plain text), after Combination drills. Its own "0 / 3 drills · 0 / 9 tiers" line. | `GroupLabel`, `OptionGroup`, `OptionRow` |
| 2 | Tier control in the detail column | Steady / Sharp / Fight Pace. How the recommended tier is marked. Best score and pass mark per tier. Each tier's brief. | `Segmented`, `body-copy`, `dl.facts` |
| 3 | Visual cues | The cue ring (Steady only) vs the existing yellow target ring, differing by more than colour (form or pulse). Opening marker. Reduced-motion version without the pulse. Contrast in all four arenas. Identical feint and attack cues. | `Effects.setTarget` ring (same mesh, so no new draw call) |
| 4 | Live feedback (HUD) | Progress line, tier name placement, toast copy for every outcome, and clearance over the touch controls at 740×360. Recommendation: no live timing numbers. | `TrainingHudView`, toasts, `train-hint` |
| 5 | Coach tips | Final copy for the 10 new codes in all four input schemes | `Coach.how()` phrasing |
| 6 | Results | Outcome breakdown as counts (no chart). Median reaction time or counter gap. Pass state and tier best. "Next tier" vs "Retry" primary action. Next-step line. | `TrainingSummary`, `PrimaryButton`, `QuietButton` |
| 7 | Progress screen | A separate Advanced training block under Training: 0 / 3 drills, 0 / 9 tiers, a tier line per drill. Core 9 / 9 untouched. | `ProgressScreen` rows |
| 8 | First-run brief | Explaining the tell and the no-guard-camping rule in the existing objective block (no extra modal) | `col-detail` objective |

The scoring, timings, outcome names and data model in this doc are the engineering contract Design writes against. Design should not invent new outcome states.

## Risks and performance budgets

The largest risk is tuning. Tier 3 windows sit near human limits, and touch input is slower than keyboard. Everything else is contained by keeping the engine, rules and event schema unchanged.

| Risk | Effect | Mitigation |
| --- | --- | --- |
| Fight Pace too hard on touch (compact wheel slide, about 50–80 ms of extra input latency) | Mobile players never pass | The same provisional table for all schemes. In 15.4, log per-scheme median reaction time, counter gap and pass rate on a physical phone (perf overlay or debug log, local only). If touch lags keyboard measurably, propose specific partner-side changes (cue lead, window, cover) with the numbers behind them. Frame data stays fixed. |
| Training becomes a pure reflex test | Players bounce off | Steady teaches with long cues and a coach line per failure. The summary gives a next step. Fight Pace is opt-in. |
| Guard camping or move spamming | Drills become trivial | "Guard down at cue" rule. Kicks before the opening are blocked by the real guard. "Jumped in" scores zero. Unit tests for each exploit. |
| Feints readable by sound or timing | Fight Pace degenerates into listening | Feint and attack share one cue routine for their first 12 ticks, including the sound call. A test asserts it. |
| Hitstop skews timing | Windows feel inconsistent | Reaction is measured from cue to guard. Counter cover is keyed off the partner's own state, not wall ticks. |
| Partner phase read too late | Counter misclassified | Snapshot the partner's `attackPhase` and `state` in `partnerIntent()`, before `world.step`. |
| Core counts or belts change by accident | Breaks existing progress | `CORE_ACTIVITIES` for every "x / 9". A regression test on the 9 ids, `BELT_REQUIREMENTS` and the 17 achievements. |
| Older clients folding new events | Crashes or lost data during UAT overlap | Optional fields only. A fold test runs post-15 events through the pre-15 `applyEvent`. |
| Duplicate result events | Inflated records and mastery | Existing `trainingReported` guard and uuid per run. Covered by a test. |
| Audio ignores settings | Sound plays while muted | Cues go through `AudioEngine.play` on the SFX channel. A test with `muted: true` asserts no cue sound is triggered. |
| Phase 16 adds techniques | Drill accept lists drift | Drills name `AttackKind` lists explicitly. |

**Performance budgets.** These sit inside `docs/PERFORMANCE.md`. Measure with the perf overlay on the low tier and record the results in `docs/PHASE_15.md`.

| Metric | Today (training) | Phase 15 budget |
| --- | --- | --- |
| Simulation CPU per frame | 0.07–0.19 ms | at most +0.05 ms (partner script and scoring are O(1) per tick) |
| Draw calls | 19–21 (+1 ring in training) | +0: reuse the ring mesh, recolour its material |
| New textures, shaders, materials | — | 0 textures, 0 shaders. The cue colour is a material colour swap (or one extra `MeshBasicMaterial`, created lazily). |
| Allocations per tick | none in controller | none: reuse the intent object and fixed-size outcome counters, no per-tick arrays |
| Gzipped JS | about 358 KB | at most +5 KB |
| Dependencies | — | 0 new |
| Frame time | 16.7 ms high, 33.3 ms low | unchanged, verified on the low tier |

## Acceptance criteria and tests

Phase 15 is done when every item below passes. During 15.1–15.3, each step runs typecheck, lint and only its own targeted tests plus the regression file. The full `npm test`, `npm run build` and the e2e suite run once, at the 15.4 release gate.

**Minimum acceptance criteria**

1. The three drills are playable at Steady, Sharp and Fight Pace. A guest can play, pass and see records with no sign-in prompt during play.
2. The nine existing activities, the core "x / 9" count, belt requirements, the 17 achievements, multiplayer, replay and cloud sync behave exactly as before.
3. Advanced training shows 0 / 3 drills and 0 / 9 tiers on its own. Passing Steady completes a drill. No advanced result changes a belt or an achievement.
4. No change to `moves.ts`, `CombatWorld`, `Fighter`, scoring, `AIController`, netplay or the Supabase schema. The diff shows none.
5. Each run commits exactly one `training.finished` event. A signed-in player's advanced records and mastery match across two devices after sync, with no double counting.
6. Holding guard all the time cannot pass Read and defend or Counter the recovery. Spamming kicks cannot pass Find the opening.
7. Feint and real-attack cues are identical at the start, in visuals and sound.
8. Audio cues use existing sounds, follow the SFX volume and stay silent when muted. Every cue is fully readable with sound off, without colour alone, under reduced motion, and announced through `aria-live`.
9. Fully playable with keyboard, gamepad, and compact and classic touch at 390×844 and 740×360. Coach tips name the active scheme's real bindings.
10. Training replays with the new drills save, play and export. Pre-15 replays still load.
11. Performance stays within the budgets above on the low tier.
12. The provisional timings have been checked on a physical phone. Any proposed touch adjustment is backed by recorded numbers.

**Targeted tests** (Vitest, on the real simulation, following `tests/training-progress.test.ts`)

| Area | Test |
| --- | --- |
| Reaction | Guard raised N ticks after the cue gives Read under the window and Late over it. Constant guard gives Guard held. A step-back whiff counts as Read. At Fight Pace, a feint with guard still up at the next cue gives Bit the feint. The median RT equals the injected delay ±1 tick. |
| Feint parity | The partner intents, ring state and cue sound call are identical for the first 12 cue ticks of a feint and of an attack. |
| Opening | An early kick is blocked and scores Early. A hit at d = 0.25W is Sharp, with p per the formula. A hit after W is blocked or Missed. Wrong zone gives Wrong target. An invalid contact gives No point with the engine's reason. |
| Counter | A buffered lead roundhouse after a blocked front kick lands before cover at Fight Pace. A late rear roundhouse is blocked by the cover (Late). Attacking first gives Jumped in. A whiff then counter works. |
| Determinism | The same tier and seed give the same partner schedule. |
| Records and counts | Per-tier keys. Recommended tier = highest passed + 1. Steady completes the drill. `advancedProgress` returns 0–3 and 0–9. The core count stays at 9 with advanced keys present. |
| Cloud dedupe | Retry, rematch and re-rendering the summary give one event per run. The same event folded twice is counted once. Post-15 events through the pre-15 `applyEvent` don't throw and leave existing fields identical. |
| Audio | With `muted: true`, no cue sound is triggered. The cue uses the SFX channel. |
| Critical regressions (one file) | Snapshot of the first nine `ACTIVITIES`, `BELT_REQUIREMENTS`, the 17 achievement ids, and achievements unchanged by advanced results. Advanced hits raise `landed`. `ReplayMeta.activity` is optional and old sets decode. |

**E2E and manual**

- **e2e** (`scripts/e2e.mjs`, Playwright): select each drill and tier by keyboard and by gamepad nav; run tier 1 to the summary; the Next tier action works; run at 390×844 with touch emulation and at 740×360 landscape.
- **Manual:** one real phone (touch) and one real controller per drill at tier 1 and tier 3, with the perf overlay on, and the results recorded in `docs/PHASE_15.md`.

## Implementation phases

The next step is the Claude Design pass (15.0). Engineering 15.1 depends only on this doc, so it can run in parallel. Each later step ships on its own branch commit, and nothing reaches `main` before the 15.4 review.

&#91;embedded content: Phase 15 implementation phases · 5 steps, 4 gates\]

Each gate is a hard stop. Steps 15.1–15.3 run typecheck, lint and their targeted tests. The full suite, build and e2e run once at 15.4.

All five open questions are resolved; see **Approved decisions** above. The Claude Design brief for 15.0 is `DOJANG_PHASE_15_DESIGN_BRIEF.md`.
