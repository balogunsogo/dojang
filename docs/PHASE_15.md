# Phase 15 — Advanced Training

Branch `phase-15-advanced-training`. Sources: `docs/phase15/PHASE_15_TECHNICAL_DISCOVERY.md` (timings, scoring, data) and `docs/phase15/DOJANG_PHASE_15_DESIGN_HANDOFF.md` (layout, copy, cues, states).

## Status

| Step | Scope | State |
| --- | --- | --- |
| 15.1 | Partner script, tier table, outcome judging, results, core counts | Done, reviewed |
| 15.2 | Records (`bestMs`), cloud fold, replay highlights and title, Progress screen block | Done, awaiting review |
| 15.3 | Selection UI, tier control, cue ring, HUD, results screen, coach polish | Not started |
| 15.4 | Release gate: full suite, build, e2e, physical-device check | Not started |

## Decisions and deviations

Approved at the 15.1 review:

- **Fight Pace cover in Counter the recovery is 3 ticks, not 0.** Measured on the real simulation: after a blocked front kick, roundhouse or lead roundhouse, a buffered punch or lead roundhouse contacts one to two ticks after a cover of 0–1, so 8 / 10 was out of reach (only side kicks were punishable). At 3, a buffered lead roundhouse beats the cover after every Fight Pace technique. Engine timing is unchanged.
- The cue lead of Counter the recovery reuses Read and defend's (45 / 24 / 12 ticks). Waits between attacks are 60–96 ticks. Feints are used only at Fight Pace in Read and defend.
- The shared no-camping rule also applies in Counter the recovery: a defence with the guard already up at the cue scores Guard held.
- An Early kick in Find the opening uses up that opening. Find the opening's tell is the guard dropping, with no half step.
- When the player strikes into the tell and the partner's attack never lands, Read and defend scores **Wrong response** (Counter the recovery scores Jumped in).
- `missed`, `undefended` and `wrong-response` have coach tips, as do all the handoff's codes (§6.4 counts).

Partner-side tuning forced by the engine (15.1):

- The half step of the tell is a quarter of full speed, so the partner attacks from about 1.15 m (as the existing attacking partner does).
- The partner holds its 1.25 m standoff while waiting. In Find the opening, the still partner returns to 1.0 m.
- Cover is keyed off the partner's own state: it re-guards on its first free tick plus the cover delay, at least one tick after.

15.2:

- `bestMs` records the best (lowest) median from **passed** runs only, per tier, matching how `bestTime` works. Records without one have no `bestMs` key, so core records keep their exact shape.
- Advanced drills start from their per-tier key (`'react-defend/2'`) through the existing `activity` option. Each run, including a retry, draws a new seeded partner schedule.
- `ReplayMeta.activity` is set only for advanced runs, so core training replays are unchanged. The replay context line adds "· Read and defend · Sharp".
- The Progress overview follows handoff §8: **Matches, Training, Advanced**. The Championships and Achievements numerals are no longer on the Overview; both remain in full on the Statistics and Achievements tabs.

## Tuning for device UAT

The tier table (`TIERS` in `src/game/training/partner.ts`) is the single source of truth. During UAT, partner-side values can be changed without a rebuild:

- Available in dev builds (`npm run dev -- --host` for a phone on the LAN) and in builds made with `VITE_TUNING=1`. Release builds ignore it.
- Add `?tune=` to the URL, for example `?tune=counter-recovery.3.cover=5,find-opening.3.window=36`. The value is saved in `localStorage` (`dojang.tune`), and `?tune=` clears it.
- The tunable keys are `attempts`, `pass`, `cueLead`, `window`, `cover` and `feint` (0–1). Invalid entries are ignored, and the console logs what was applied.
- A run in progress keeps its values; the next run picks up the change. Frame data and combat timing are never tunable.

## Fight Pace latency model (touch check)

`tests/fight-pace-latency.test.ts` drives a scripted player on the real simulation. The player responds a fixed number of ticks after each visible event; that delay stands for human reaction plus input latency (touch adds about 50–80 ms). These are model numbers, not device measurements. The physical-phone check stays in 15.4.

Run the sweep with `DOJANG_SWEEP=1 npx vitest run tests/fight-pace-latency.test.ts`, and add `DOJANG_TUNE='…'` to try a change. Pass rates are over 20 seeds at the shipped table:

| Drill (Fight Pace) | Response measured from | Passes up to | Fails from |
| --- | --- | --- | --- |
| Read and defend | the tell, to guard up | 333 ms (100%) | 367 ms (75%) |
| Find the opening (lead roundhouse) | the guard dropping, to the kick | 300 ms (95%) | 333 ms (0%) |
| Counter the recovery (lead roundhouse) | the block landing, to the press | 133–217 ms (100%) | 233 ms (50%), 267 ms (10%) |

What this means for touch:

- **Read and defend** is achievable for a typical touch response (about 280–330 ms from the tell) and challenging at the slow end.
- **Find the opening** is tight. The player has to use a lead kick within about 300 ms; a rear roundhouse (startup 11) misses the 0.5 s window at the same reaction.
- **Counter the recovery** can't be done by reacting to the block. The press must land during blockstun, about 130–220 ms after the block (a press earlier than about 130 ms expires from the 10-tick input buffer). A pure reaction on touch (about 270–330 ms) is too late. The skill is anticipating the press, as the coach tip says.

Measured alternatives, if the phone check shows touch players can't pass:

| Change | Effect in the model |
| --- | --- |
| `counter-recovery.3.cover=6` | Counter press window extends to 267 ms (100%) |
| `counter-recovery.3.cover=8` | Counter press window extends to 300 ms (100%) |
| `find-opening.3.window=36` | Lead-kick opening passes up to 400 ms |

## Checks run

Each step runs typecheck and its targeted tests (`tests/advanced-training.test.ts`, `tests/training-progress.test.ts`, `tests/fight-pace-latency.test.ts`, plus the replay, profile, cloud and export suites, since 15.2 touches the recorder and fold). The repository has no lint script. The full suite, build and e2e run at 15.4.

Simulation cost: the partner and judging code takes about 0.2 µs per tick in Node (`world.step` takes about 0.8 µs), indistinguishable from the existing Block → Counter drill. Most of that is timer overhead. Nothing is allocated per tick.
