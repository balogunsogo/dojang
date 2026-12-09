# Phase 16A — Expanded techniques: grounded foundations

Five new techniques: **Axe**, **Lead-leg axe**, **Hook**, **Push** and **Twisting**. A **Technique set** setting lets players reach them. The default controls, the original eight techniques, online play, replays and progression are unchanged. This follows `DOJANG_PHASE_16_TECHNICAL_DISCOVERY.md` §7 (16A) and §12. 16B and 16C have not started.

## Release note

> **New kicks: axe, lead-leg axe, hook, push and twisting.** Choose **Settings → Controls → Technique set → Precision** to put them on your kick buttons. Your roundhouses stay where they are. **Core** (the default) keeps the controls you know. The new kicks work on touch (wheel and classic buttons), keyboard and gamepad, in every mode, for guests too.

## The techniques

All five numbers are provisional. They have not been balance-simulated across all six fighters (see Limitations).

| Technique | Korean | Leg | Target | Startup / active / recovery | Stamina | Damage | Strike path | Role |
|---|---|---|---|---|---|---|---|---|
| Axe kick | Naeryeo chagi | rear | head | 14 / 4 / 22 | 15 | 13 | descending | Heavy finisher. Its high stamina cost makes it a guard-breaker (block cost = 0.8 × stamina). Long recovery is the punish window. |
| Lead-leg axe | Apbal naeryeo chagi | lead | head | 11 / 3 / 17 | 11 | 9 | descending | Quicker, shorter drop from the front leg. |
| Hook kick | Huryeo chagi | rear | head | 14 / 4 / 20 | 14 | 12 | lateral | Side-kick chamber, then the heel sweeps back across the head. |
| Push kick | Mireo chagi | lead | body | 8 / 4 / 15 | 8 | 4 | straight | Stopper: low damage, large pushback (4.6 vs 1.4 for the lead roundhouse). |
| Twisting kick | Bituro chagi | rear | body / head | 12 / 4 / 18 | 12 | 10 | angled | Knee across to the inside line, hip turns in, foot snaps outward. |

- **No turning bonus:** none of the five is a turning technique (`turning: false`, `turnDegrees: 0`), so they never earn turning points.
- **Head-only kicks:** a body request for the axe or hook is promoted to head. `resolveHeight` now falls back to the move's first listed height. Every original move lists body first, so nothing changes for them.
- **One hit per attack:** every attack hits at most once (the existing `hasHit` guard).
- **Push in Counter the recovery:** the push's 8-tick startup is slower than the lead roundhouse's 7, so it is no shortcut there.

## Architecture

- **Technique ids:**
  - `ATTACK_KINDS` is append-only. The original eight keep indices 0–7, and the new five are 8–12.
  - `CORE_KINDS` names the original eight.
- **Curved strike paths** (`MoveDef.path`, `Fighter.pathPoint`):
  - Each path is a list of anchors in the attacker's local frame. The sweep runs through them across the active window with the same smoothstep as the straight strike, and is mirrored for southpaw and rotated by facing.
  - The last anchor is the impact. The distance latch shifts the whole path forward or back, with a 0.5 m minimum for path moves.
  - Straight moves still take the original code path: this is proven by the golden test below.
- **Hit reactions:** the hook and twisting kick come from the defender's right like the lead roundhouse, so the reaction side is set to match.
- **Netplay:**
  - The attack field is now 5 bits (`ATTACK_MASK = 31`, room for 31 techniques). Existing values encode bit-for-bit as before.
  - The client sends `v = p2.<build id>`. The room server already refuses a guest whose version differs from the host's, so a 16A build never meets an older one. The server code is unchanged and passes its typecheck.
- **Replays:**
  - Rows already store `ATTACK_KINDS.indexOf` as a float, so the new indices fit and old recordings decode unchanged.
  - No format version bump was needed. Nothing new is serialized.
- **Technique sets** (`src/game/input/techniqueSets.ts`):
  - There are seven kick slots: four rear-leg and three lead-leg. A set says which technique each slot throws.
  - `InputManager.press` maps slot → technique on the device, after the lead modifier. The simulation, peers and replays only ever see the final technique.
  - The set is a local control preference (`settings.techniqueSet`). It is not progression, it is not synced, and an unknown value falls back to Core.
  - **Core:** identity.
  - **Precision:** front→axe, round→round, side→hook, back→twist, lead front→push, lead roundhouse→lead roundhouse, lead side→lead axe.
- **UI:**
  - Settings → Controls has a "Technique set" choice (the existing setting-row and segmented control, with a one-line description of the set).
  - The touch wheel, the compact Kick button and the classic buttons show the set's technique names. Core keeps its original labels exactly.
  - The Control reference lists what each slot throws in the chosen set.
- **Coach:** hints name the slot that throws a technique in the active set. If the set doesn't carry it, the hint names the set to switch to.
- **Mastery and names:** `TECHNIQUE_NAME`, the coach and the training toasts name the new techniques. Mastery is keyed by technique id, so the new ids track automatically with no Supabase migration. Belts, the 17 achievements and the core and advanced drill counts are unchanged.
- **AI** (opt-in, conservative):
  - Reactions, punishes, stop-kicks and combo follow-ups use only the original eight.
  - The tactical layer adds the new five only when a profile opts in, scaling each one's pick probability by `aiWeight` (0.5–0.6) × `expanded`:
    - White belt: off (0);
    - Red belt: 0.5;
    - Black belt: 0.8.
- **Animation** (`attackKeys`):
  - Every technique has its own key poses:
    - axe: straight-leg rise, lean back, heel drop;
    - lead axe: weight back onto the rear leg;
    - hook: side-kick chamber, reach past the head, heel hooks back;
    - push: square knee lift, flexed foot, hips driving through;
    - twist: knee across, hip turns in, outward snap.
  - The path moves key the active window at the first, middle and last anchor, so the foot you see is the foot the simulation sweeps.
  - Southpaw uses the existing pose mirror. There are no new meshes, textures or draw calls.

Pose-lab captures (`node scripts/dev/pose-lab-capture.mjs <url> <out.png> <moves> side|front`). Columns: stance · mid-startup · chamber · path start · impact · recovery 40% · recovery 80%.

![Pose lab, side](phase16/pose-lab-side.jpg)
![Pose lab, from behind](phase16/pose-lab-front.jpg)

Precision on touch (compact wheel, classic buttons) and the setting:

![Precision wheel](phase16/precision-wheel.jpg)
![Precision classic](phase16/precision-classic.jpg)
![Technique set setting](phase16/technique-set-setting.jpg)

## Audit (§12)

- **Move ids:** appended after the original eight. `tests/phase16-techniques.test.ts` pins the order and the per-id lookup.
- **Codec:**
  - It moved from 4 bits to 5. All 13 techniques × 2 heights round-trip, and the original eight encode to the same values.
  - `predictFrom` masks bits 0–19, so prediction still drops new presses.
- **Cloudflare room server:**
  - Unchanged. It compares `v` (truncated to 32 characters). `NET_VERSION` is capped at 32.
  - `server/` typecheck passes.
- **Old replay encoding:**
  - The move and reaction indices 0–7 are unchanged and decode as before.
  - The new kinds store and restore their attack and hit reaction (test).
- **Curved contact geometry** (tests):
  - The axe descends monotonically onto the head with no lateral drift.
  - The hook sweeps laterally at head height.
  - The twist runs from the inside line out, forward and up.
  - Paths mirror for southpaw.
  - The latch pulls a path in for a close opponent.
  - Each technique lands once, only in its active window, whiffs out of range and is blocked by a frontal guard.

## Verification

- `npm run typecheck`: clean. `npm test`: 21 files, 317 passed (1 skipped, as before).
- **Golden test:** strike points of the original eight (both heights) and a scripted 1,800-tick two-fighter exchange (moves, footwork, guards and hits through to a KO). `tests/fixtures/core-fingerprint-main.json` was recorded on `main` before this work and matches exactly.
- The existing AI, replay, rollback, competitive, training and advanced-training suites pass unchanged.
- `npm run build`: passes.
- `node scripts/dev/technique-set-check.mjs <preview-url>` (phone landscape, 7/7):
  - the Kick button shows Axe and throws an axe kick;
  - the wheel lists the Precision techniques;
  - classic buttons show and throw the set's techniques;
  - Core labels are unchanged;
  - the setting saves.

## Deviations from the discovery document

- **Selector:** a fixed pair of sets (Core and Precision) instead of per-slot customization, as the smallest usable selector. A Custom set can be added on the same slot mapping.
- **Couch play:** both local players share the device's set.
- **AI:** White belt doesn't use the new techniques at all, so the easiest opponent stays as it was.
- **Pose lab:** it gained a "path start" column for every row.
- **Existing frame-data test:** it asserted impact z > chamber z for every move. That still holds for straight moves; path moves are now checked to end on their impact instead.

## Known limitations

- **Balance:** numbers are provisional. The seeded six-fighter simulation sweep from §6.3 (usage distribution, KO rate, win-rate drift) is not done yet. One hard-vs-hard 90 s check confirms the AI uses the new kicks less than the core ones.
- **Hook vs guard:** the hook doesn't wrap around a frontal guard. Guard is still arc-based, so a guarded hook is blocked like any other kick.
- **Counterplay** is only what the frame data gives: the axe's long recovery, the push's low damage, the head-only kicks' slower startup. Nothing is scripted.
- **Server version check:** the room server checks the guest's version against the host's but does not re-check a host's version on reconnect. This was already true; unlikely in practice, because a reconnect reloads the same build.
- **Drills:** the core drills ask for core techniques. With Precision selected, the coach says to switch to Core for those steps. There is no "New kicks" practice drill yet; Technique practice and the kick challenges accept every technique.
- **Real phones:** observations are pending production testing, per the ship-first workflow.
