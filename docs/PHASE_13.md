# Phase 13: New Arenas

The branch is `claude/phase-13-arenas`, built on `main` at `03ab263` (Phase 12B and the replay skip icons merged). DOJANG goes from one environment to four.
- **The Dojang:** unchanged, and still the default.
- **Three new arenas:** Championship Arena, Courtyard and Community Gym.
- **The Dojang Open travels:** quarterfinal in the Community Gym, semifinal in the Dojang, final in the Championship Arena.
- **Replays and exports** show the arena the match was played in.

Arenas are cosmetic. The arena id never enters the simulation, the input stream, snapshots or rollback state. Combat, movement, spawns, boundaries, scoring, AI, netcode, tournament rules and both camera clamps are unchanged.

The design source is `docs/phase13/`:
- `DOJANG_PHASE_13_DESIGN_HANDOFF.md`;
- `renders/` and `assets/thumbnails/`, as delivered;
- `reference/`, the scratch prototype: construction reference only, not imported and not built;
- `screens/`: the boards, re-encoded as 1× JPEG. The 2× PNG originals are 66 MB.

## 1. Architecture

| Part | Implementation |
|---|---|
| Registry | `src/game/render/arenas/`. `ids.ts` holds `ArenaId`, names and descriptions, `toArenaId` and `hostArena`; it has no Three.js, so the UI, settings and netcode can use it. `index.ts` holds `ARENAS`, `buildArena(id, quality)` (an unknown or missing id builds the Dojang) and `applyArena`. |
| Handle | `{ group, sun, background, fog, exposure, dispose }`. |
| The Dojang | `dojang.ts` wraps `buildDojang` without touching `Dojang.ts`: background `#1A1510`, no fog, exposure 1.05. |
| Where it is built | `GameSession.init()`, and the standalone replay viewer's `Hall`. One arena at a time: built at match start and disposed with the session. `MenuStage` stays on the Dojang. |
| Background, fog, exposure | `applyArena` sets them on the scene and renderer and returns a restore function. The session and the viewer call it on dispose. |
| Construction | `kit.ts`, the same rules as `Dojang.ts`. World-space boxes and cylinders get a vertex colour, are made non-indexed and merged once per material. Repeats are instanced. Canvas textures are at most 512 px. No downloads, post-processing, extra contexts, reflections, particles or animation. |
| Disposal | `disposeGroup` frees every geometry, material, referenced texture, instanced buffer and shadow map once. |

### Where the arena comes from

| Mode | Source |
|---|---|
| Arcade, Competitive, Training, couch | `settings.arena` (default `'dojang'`), chosen with the ArenaPicker |
| Online | The host's `settings.arena`, sent as `MatchCfg.arena`. The guest resolves it with `hostArena`: missing (an older host) or unknown → the Dojang. |
| The Dojang Open | `venueFor(stage)`: `qf → gym`, `sf → dojang`, `f → championship`. Derived, never stored. |
| Replay viewer and export | `ReplayMeta.arena`, written when the recorder is created. Missing → the Dojang. |

## 2. Files by step (one commit each)

1. **Interface.** `arenas/{ids,kit,types,dojang,index}.ts`, `GameSession.ts`, `Replay.tsx` (`Hall`).
2. **Community Gym.** `arenas/gym.ts`.
3. **Courtyard.** `arenas/courtyard.ts`.
4. **Championship Arena.** `arenas/championship.ts`.
5. **Settings and picker.** `useGameStore.ts` (`settings.arena`, `migrateSettings`), `ArenaPicker.tsx`, `menu.css`, `Menu.tsx` (Sparring, Training), `Friend.tsx` (couch), `MatchScreen.tsx`, `src/assets/thumbnails/*.webp`.
6. **Online.** `NetClient.ts` (`MatchCfg.arena`), `ids.ts` (`hostArena`), `Friend.tsx` (host picker, guest line).
7. **The Open.** `tournament.ts` (`VENUE`, `venueFor`, `VENUE_LINE`), `Tournament.tsx`, `tournament.css`, `Overlays.tsx` (Next block), `MatchScreen.tsx` (loading line).
8. **Replays.** `recorder.ts` (`ReplayMeta.arena`), `GameSession.ts`, `Replay.tsx`.

Then:
- **Tests and checks.** `tests/arenas.test.ts`, `scripts/dev/arena-check.mjs`, `arena-ui-check.mjs` and `arena-online-check.mjs`. The same commit raised the gym's overhead steel to 4.18 m (see §3).
- **Two small fixes the arena work exposed** (§3): `kit.tsx` (`useGamepadNav`) and `NetClient.ts` (host re-sends its cfg).

## 3. Decisions and deviations

| Topic | What and why |
|---|---|
| Gym overhead clearance | The prototype hung truss chords at 3.95 m and the duct at 3.5–4.2 m, over the mats. The gameplay camera can rise to its 4.2 m clamp, and the Dojang's beams start at 4.18 m. Trusses and duct now sit at 4.18 m or higher, and the duct moved to z 4.9 so it clears the strip lights. |
| Gym pilasters | "Every 4.8 m" is kept where the wall is clear. They are left out behind the mirror (+x) and where the shelves, counter or windows sit. Corner pilasters are added. |
| Courtyard walls | The prototype left gaps between the gallery, the back wall and the front wall. These are closed (gallery end walls and short wall runs), so no camera sees past a corner. |
| Courtyard ground | A 47 m disc instead of a 90 m square, so nothing visible lies beyond the 48 m sky dome or 50 m from centre (the 60 m far plane rule). |
| Ridgeline textures | The handoff gives 2048 × 256 for the silhouettes, but also "≤ 512 px", which the brief repeats. They are 512 × 128 periodic silhouettes, repeated 3× around each card. |
| Scoreboard and walls | The four scoreboard faces and the four gym walls are merged into one mesh each: one draw call instead of four. |
| Championship crowd | Every seat draws the same seeded numbers, so the low tier's 40 % is a subset of the high tier's 62 %. 997 spectators on high and medium (with heads) and 647 on low (no heads). |
| Lantern and bag positions | Moved to the handoff's coordinates: lanterns at z −7.0 and the gym's bags at x 6.82, so their footprints clear 6.4 m. The prototype had them slightly inside. |
| Thumbnails | The delivered WebPs were about 15 KB each. They are re-encoded to quality 80 (7.2–9.3 KB, 33.5 KB in total) to meet the "under 10 KB" budget. They are build assets, loaded only by the setup screens and the Open's Entry. |
| Picker on phone landscape | The board shows four 176 px tiles, which don't fit the 460 px setup column. On phone landscape, screens with a picker (`.has-arena`) widen to 744 px plus the edge, and the scrim strengthens to match. At 844 × 390 the tiles measure 176 × 99. |
| Picker under 360 px | Names only (44 px tiles) via a viewport query, since tiles would be under 120 px wide. |
| Training detail column | `aria-live` moved from the column to its objective block, so choosing an arena isn't announced as an objective change. |
| Open Pre-match context | "The Dojang Open · No. 5 · Final · Championship Arena" replaces "… · Bout 3 of 3", as the handoff specifies. The bout count is still in the bracket's footer. |
| Open Entry | "The road to the title" replaces the facts line ("Competitive rules · best of three · …"), as specified. |
| Phone bracket pager | The handoff doesn't specify it. It gets the same 12 px venue line above the fixtures, in fg for the next stage. |
| `useGamepadNav` fix | Found while testing the picker with a gamepad, and pre-existing. Any settings-backed control re-rendered the menu with a new `onBack`, which restarted the poll and forgot held buttons, so one D-pad press repeated every frame. Round length jumped from 1:30 to 2:00 and beyond. `onBack` is now read through a ref. `gamepad-check` passes 8/8. |
| Host cfg on join | Found while testing the guest line, and pre-existing. The host sent its `MatchCfg` only on connect and on change, so a guest who joined later saw default rules (and arena) until the host changed something. Matches were unaffected, because `start` carries the cfg. The host now also sends it when a guest arrives. `online-check` passes 25/25. |
| Not built | The desktop large preview (optional, §12), and a live score on the Championship scoreboard (optional; it stays static). |

## 4. Performance (perf overlay counts, `scripts/dev/arena-check.mjs`)

**Environment:** headless Chromium with **SwiftShader (software rendering)** in a cloud container. Draw calls, triangles, geometries and textures come from `renderer.info`, the same source as the perf overlay (`?perf=1`). They are measured with two fighters with headgear, the gameplay camera, and the shadow pass included, at 1280 × 720. They are device-independent. **FPS here (2–9) says nothing about real devices; it is not reported as performance.**

| Arena | Tier | Draw calls | Triangles | Geometries | Textures |
|---|---|---|---|---|---|
| The Dojang | high | 24 | 108.5k | 18 | 9 |
| The Dojang | medium | 24 | 108.5k | 18 | 9 |
| The Dojang | low | 22 | 55.4k | 19 | 7 |
| Championship Arena | high | 18 | 140.8k | 14 | 7 |
| Championship Arena | medium | 18 | 140.8k | 14 | 7 |
| Championship Arena | low | 15 | 63.5k | 14 | 5 |
| Courtyard | high | 17 | 115.1k | 13 | 11 |
| Courtyard | medium | 17 | 115.1k | 13 | 11 |
| Courtyard | low | 15 | 61.1k | 14 | 9 |
| Community Gym | high | 17 | 110.2k | 13 | 9 |
| Community Gym | medium | 17 | 110.2k | 13 | 9 |
| Community Gym | low | 15 | 57.1k | 14 | 7 |

- **Within budget.** Every arena is within ≤ 40 calls and ≤ 150k triangles at every tier, and each new arena uses fewer calls than the Dojang.
- **The Championship crowd is the largest cost** (140.8k triangles on high). If real devices struggle on high, the handoff's next step is 50 % occupancy.
- **The Dojang is unchanged.** `main` at `03ab263`, measured the same way, gives identical counts (24 / 108.5k / 18 / 9 high; 22 / 55.4k / 19 / 7 low). `docs/media/phase13/dojang-main-vs-branch-*.jpg` shows the two side by side. The only differences come from the camera still easing in when each frame was captured.
- **No leaks.** One page played Courtyard, Championship, Gym, then Courtyard again, quitting to the menu between matches. Each match's geometry and texture counts equal a fresh page's for that arena, and no session survives quitting (`arena-ui-check`).
- **Real devices.** These still need a perf-overlay pass on real devices (iPhone, mid-range Android, desktop) for frame time.

## 5. Verification

| Check | Result |
|---|---|
| `npm run typecheck` (`tsc -b`) | Pass |
| Lint | **No lint script or linter is configured in this repository**, so nothing was run. |
| `npm test` (Vitest) | 182 passed (146 existing, unchanged; 36 new in `tests/arenas.test.ts`) |
| `npm run build` | Pass |
| `tests/arenas.test.ts` | See the list below. |
| `scripts/dev/arena-check.mjs` | 25/25: counts per arena and tier; every replay preset after a real knockout, at 16:9 and 9:16 |
| `scripts/dev/arena-ui-check.mjs` | 48/48: picker layout at 1440 × 900, 844 × 390, 740 × 360, 390 × 844 and 320 × 640 (column count, tiles ≥ 44 px, no sideways scroll); accessible names; keyboard, gamepad and the brass focus ring; no animation; remembered after a reload; plays in Sparring, Training and couch; arena lifetime; the Open's venues by stage, including after resume, with the venue copy |
| `scripts/dev/arena-online-check.mjs` (local relay, two browsers) | 9/9: host picks, guest sees "Arena · Championship Arena · the host's choice", both play in it with no desync. With a simulated newer host sending an unknown id, the guest sees the fallback line and plays in the Dojang while the host plays in the Courtyard: no desync, and positions and stamina agree. |
| Existing checks re-run | `open-check` 48/48, `open-bracket-fit` 16/16, `online-check` 25/25, `gamepad-check` 8/8 |

`tests/arenas.test.ts` covers:
- the `buildArena` fallback and the Dojang's values;
- apply and restore;
- build and dispose on each tier;
- every vertex within 50 m;
- the mat grid clear between 5 cm and 4.15 m;
- prop footprints beyond ±6.4 m;
- finished geometry on four sides beyond 7 m and overhead;
- the Championship low-tier rules (40 %, no heads, 4 banners, spot 12);
- `venueFor`;
- settings migration;
- the `MatchCfg` arena fallback, including a JSON round trip;
- the `ReplayMeta` default;
- determinism: real `GameSession`s in all four arenas and an unknown id, driven by identical seeded inputs for 40 s, give identical rollback snapshot checksums and identical final snapshots;
- a source check that combat, rules, AI, input, netcode and the headless tournament never import the arenas (`NetClient` imports the id type only).

## 6. Evidence (`docs/media/phase13/`)

| Files | What |
|---|---|
| `<arena>-game-high.jpg`, `<arena>-game-low.jpg` | Gameplay camera, 1280 × 720, perf overlay visible |
| `<arena>-broadcast.jpg`, `-side`, `-close`, each with a `-2` variant | Replay presets at 16:9 on two highlights (a head kick and the knockout) |
| `<arena>-pbroadcast.jpg`, `-pside`, `-pclose` | The same presets at 9:16 (720 × 1280) |
| `…-other.jpg` | The same presets with the clip's camera side flipped: the other side of the fighters |
| `ui-*.jpg` | The picker at each viewport; Training; couch; online host and guest (including the unknown-id line); Open Entry, Bracket, Pre-match and Next block |
| `dojang-main-vs-branch-*.jpg` | The Dojang on `main` (top) and on this branch (bottom) |

**Compared with `docs/phase13/renders/`:** the gameplay views of all three arenas match the reference renders in layout, palette, lighting and props. The new captures add the gym's raised trusses and the closed Courtyard corners. Courtyard pines and walls, the Championship stands, crowd, banners and truss, and the gym's mirror, posters and kit all appear where the renders put them. No capture at either aspect or from either side shows a void, back face or missing geometry. The portrait frames show the dark roof and truss (Championship), sky and ridgelines (Courtyard), and strips, trusses and ceiling (Gym).

## 7. Known limitations and follow-ups

- **Real devices.** Real-device frame times are not measured here (SwiftShader only). Run `?perf=1` in each arena at high and low on an iPhone and a mid-range Android.
- **iOS.** The picker, thumbnails and 2 × 2 layout were checked in Chromium with touch emulation, not on iOS Safari.
- **Optional items not built (§12):**
  - the desktop large preview;
  - a live score on the Championship scoreboard.

  Built: banners, the ribbon band, the hall roof beyond the Courtyard wall, and all three gym posters.
- **Older builds online.** An older build in a room has no arena field: a newer guest of an older host plays in the Dojang, as the host does; an older guest of a newer host also plays in the Dojang. Neither causes a desync.
- **No lint configuration.** ESLint or similar could be added separately.
