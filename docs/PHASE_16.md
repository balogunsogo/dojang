# Phase 16 — Expanded techniques

- [Phase 16A — grounded foundations](#phase-16a--grounded-foundations): axe, lead-leg axe, hook, push, twisting.
- [Phase 16B — rotation and aerial](#phase-16b--rotation-and-aerial): spinning hook, tornado, jumping back.
- [Phase 16C — deception, footwork and combinations](#phase-16c--deception-footwork-and-combinations): question-mark, switch roundhouse, skipping cut, double roundhouse; the six-fighter balance sweep.

# Phase 16A — grounded foundations

Five new techniques: **Axe**, **Lead-leg axe**, **Hook**, **Push** and **Twisting**. A **Technique set** setting lets players reach them. The default controls, the original eight techniques, online play, replays and progression are unchanged. This follows `DOJANG_PHASE_16_TECHNICAL_DISCOVERY.md` §7 (16A) and §12.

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

# Phase 16B — rotation and aerial

Three turning techniques: **Spinning hook**, **Tornado** and **Jumping back**. The tornado and jumping back kick are delivered in the air, using a short, deterministic jump. A third technique set, **Rotation**, carries them. Core and Precision are unchanged, the original eight still match the `main` recording exactly, and online play, replays and progression need no format change. This follows the discovery document's §3.4, §3.5, §4 and §7 (16B).

## Release note (16B)

> **New turning kicks: spinning hook, tornado and jumping back.** Choose **Settings → Controls → Technique set → Rotation**: tornado on the front-kick button, spinning hook on side, jumping back kick on back. Your roundhouse and the Core lead-leg kicks stay where they are. All three are turning kicks in Competitive (4 points to the trunk, 6 to the head) and leave you exposed if they miss. They work on touch, keyboard and gamepad, for guests too.

## The techniques (16B)

The numbers are provisional, as in 16A.

| Technique | Korean | Target | Startup / active / recovery | Stamina | Damage | Turn | Airborne | Strike |
|---|---|---|---|---|---|---|---|---|
| Spinning hook | Dwi huryeo chagi | head | 17 / 4 / 24 | 18 | 15 | 270° | no | The heel sweeps across the head on a lateral path, carried round by the spin |
| Tornado | Dolgae chagi | body / head | 19 / 4 / 26 | 20 | 16 | 360° | 0.32 m apex, 8 ticks before to 9 after the active start | An airborne roundhouse at the three-quarter turn |
| Jumping back kick | Twieo dwi chagi | body | 18 / 5 / 26 | 20 | 18 | 180° | 0.30 m apex, 7 ticks before to 8 after | A heel straight back, in the air |

- **Rotation and turning bonus:**
  - All three spin clockwise from above, the back-kick direction: the rear shoulder leads and the head looks over it.
  - Each turn completes, so recovery ends a full turn later, facing the opponent.
  - All three are turning techniques (`turnDegrees` ≥ 180). Competitive scoring uses the existing `Ruleset` path unchanged.
- **Risk:** long recovery, no combination cancel (`cancelAfter: 99`) and the highest stamina costs in the game. These give a strong whiff and landing penalty.

## Architecture (16B)

- **Ids:** `spinHook`, `tornado` and `jumpBack` are appended at indices 13–15. The 5-bit codec has room up to 31.
- **Aerial model** (`MoveDef.aerial`, `aerialLift`):
  - The root height is a fixed parabola of the attack tick. It is zero outside takeoff → landing, set relative to the attack's own startup (so a tired, slower start shifts the jump with it).
  - It is a pure function of the move and the tick, so the simulation, rollback re-simulation, replays and every render rate compute the same value. Nothing new is stored or sent.
  - `Fighter.lift` and the replay view's `FighterView.lift` both derive it from the attack state.
- **Strike point:** the strike point of an aerial technique rises with the root at that exact instant of the active window. Its move geometry is authored relative to the airborne root, so the scored contact lands on the trunk or head.
- **Hurt volumes:** an airborne fighter's head, trunk and leg volumes rise with it (`testStrike` and `testLegs` take the defender's lift). A low strike can pass under a jump, and a high one can meet it.
- **No floating or sliding:**
  - Aerial techniques travel only while airborne; the advance is spread over the airtime, with no ground travel before takeoff.
  - Velocity is zeroed on the landing tick, so the feet plant.
  - Facing is locked while airborne (no steering mid-jump) and resumes on landing.
- **Rendered height:** through an uninterrupted aerial attack the renderer's root follows `aerialLift` exactly (takeoff, apex, descent and landing on the simulation's tick, at any frame rate).
- **Interrupted jumps:** a jump cut short by a hit ends in the simulation at once. Only then does the renderer let the body fall under gravity rather than snapping to the floor (render-only; see limitations).
- **Animation** (procedural keys in `attackKeys`):
  - **Spinning hook:** a load and pivot on the lead foot, then a look over the shoulder with the back turned and the knee rising behind. The straight leg is carried round through the first, middle and last anchors of its path, then follows through on a whiff or re-chambers and completes the turn.
  - **Tornado:** a step-through under the body as the turn begins, a crouch with the back to the opponent, then takeoff through the toes. In the air the lead knee drives up and the kicking leg chambers; the roundhouse lands at yaw −282° (≡ 78°, the roundhouse's own impact angle). The feet reach for the mat, land on the simulation's landing tick, absorb and settle.
  - **Jumping back kick:** a pivot and sink, a jump, a tucked chamber with the back turned, then the heel straight back. The fighter lands still turned, absorbs, then finishes the turn.
  - **Landing variants:**
    - hit: retract;
    - blocked: rebound;
    - whiff: over-rotation and a deeper landing.
  - The yaw turns continuously through startup and the active window (tested), so there is no snap.
- **Animator:** the root height follows the same `aerialLift` curve, interpolated between ticks. The blob shadow stays on the mat, and the camera still frames the ground positions, so it doesn't bob.
- **Reaction side:** the spinning hook and tornado arrive from the attacker's left, as the hook and lead roundhouse do.
- **Audio:** the turning whoosh now comes from `move.turning` (plus the side kick, as before), in play and in replays. It is unchanged for the original eight.
- **Rotation set:** front→tornado, round→round, side→spinning hook, back→jumping back, with the Core lead-leg kicks.
  - The labels are Tornado, S·Hook and J·Back.
  - The coach names the Rotation slot, or says to switch to Rotation.
  - Core and Precision are byte-for-byte unchanged (tested).
- **AI:**
  - The new kicks join the opt-in tactical pool (`aiWeight` 0.35 spinning hook, 0.2 tornado and jumping back; none at White belt). They are never used to punish, stop-kick or combo.
  - A seeded check (6 seeds, 2 min per difficulty and ruleset) shows their share of AI attacks:
    - Competitive: Red belt 7%, Black belt 11%;
    - Arcade: Red belt 8%, Black belt 13%.
  - Most of the Arcade share is the jumping back kick (5–10%, valued by damage there). The back kick stays the most used, as before.
- **Reduced motion:** nothing new moves the camera. Turning hits use the existing shake and flash paths, so Reduce camera shake and Reduce hit flashes apply as before.

Pose lab (side and three-quarter). Aerial rows show stance · mid-startup · takeoff · active start · impact · landing · late recovery:

![Pose lab 16B, side](phase16/pose-lab-16b-side.jpg)
![Pose lab 16B, three-quarter](phase16/pose-lab-16b-quarter.jpg)

The Rotation set on the compact wheel:

![Rotation wheel](phase16/rotation-wheel.jpg)

## Verification (16B)

- `npm run typecheck`: clean. `npm test`: 22 files, 344 passed (1 skipped, as before).
- `tests/phase16b-rotation.test.ts` (27 tests) covers:
  - **ids and data:** append-only order and the golden recording of the original eight;
  - **codec:** the new ids round-trip;
  - **turning:** every technique is a turning kick exactly when its animation shows the back to the opponent before contact (all 16), and the Competitive verdict agrees;
  - **spins:** they complete to STANCE − 360° for every outcome and turn monotonically, with no snap;
  - **scoring:** Competitive gives 4 and 6 points;
  - **lift:** the curve's shape; the fighter leaves and meets the mat on the planned ticks; it travels only in the air and is stationary after landing; the strike point rises with the root; hurt volumes rise; facing is locked mid-jump;
  - **contact:** each technique hits once in its window, is blocked from the front and whiffs out of range; the spinning hook's lateral sweep;
  - **rendered root (`RootLift`):** takeoff, apex, descent and landing equal `aerialLift` on every render frame (120 Hz and 20 Hz) and land on the simulation's tick; an interrupted jump (synthetic and a real mid-air hit) falls continuously under gravity to the mat;
  - **replay:** rows reproduce the lift and the hit reaction tick by tick, and drive the rendered root exactly as the live match does;
  - **rollback:** snapshot and restore mid-air reproduce the jump exactly; two rollback peers trading the new kicks over a lossy, jittery link (with over 100 airborne frames) end with identical checksums and no desyncs;
  - **Rotation set:** the mapping (keyboard, gamepad and touch share `press()`) and the coach hints.
- `npm run build` and the `server/` typecheck pass.
- `node scripts/dev/technique-set-check.mjs <preview-url>`: 10/10. New checks: the Rotation Kick button shows and throws an airborne tornado, and the wheel lists the Rotation techniques.

## Deviations (16B)

- **Extension for curved paths:**
  - The competitive "extension at contact" for curved-path techniques is now measured from the 0.5 m minimum the distance latch allows, not from the chamber.
  - A path's chamber can sit at or beyond its impact depth. Before this, a slightly close 16A axe kick read as "No clean contact", and the hook read as always fully extended.
  - Straight techniques are unchanged.
- **Recorder fix:** `ReplayRecorder.dispose()` now also drops a set that was already sealed. A seeded replay test exposed it: with the new AI options, a Red-belt match ended within its window. Callers keep their own reference to a sealed set, so nothing else changes.
- **Jumping back kick height:** it targets the body only, as the discovery document suggests ("body initially").
- **Collision:** body collision stays planar. An airborne fighter still collides with the opponent, so a jump can't pass over them.

## Known limitations (16B)

- **Balance:** numbers are provisional. (The six-fighter sweep has since been run: see 16C.)
- **Hit mid-air:** when a fighter is hit in the air, the simulation puts them on the mat at once (hurt volumes back on the ground), while the renderer shows a short fall of about 0.25 s.
- **Evasion:** the jumping back kick's evasion is modest. The trunk volume is generous (0.2 m radius plus the strike radius), so most body kicks still connect during the jump; only low strikes pass under.
- **Tornado stance:** the tornado returns to the stance it started from (an arcade simplification; some schools land switched).
- **Fighter size:** strike geometry is shared across fighter sizes, as for every technique.
- **Real phones:** observations are pending production testing.

# Phase 16C — deception, footwork and combinations

The last four techniques: **Question-mark kick**, **Switch roundhouse**, **Skipping cut kick** and **Double roundhouse**. A fourth technique set, **Combination**, carries them. Core, Precision and Rotation are unchanged. The original eight still match the `main` recording exactly, and online play, replays and progression need no format change. This phase also runs the six-fighter balance sweep deferred from 16A and 16B.

## Release note (16C)

> **New kicks that deceive, switch and chain: question-mark, switch roundhouse, skipping cut kick and double roundhouse.** Choose **Settings → Controls → Technique set → Combination**: question-mark on the front-kick button, switch roundhouse on side, double roundhouse on back and the skipping cut kick on lead side. Press Double once for a roundhouse, then again as it lands for the second kick. Roundhouse and the lead front and lead roundhouse stay where they are. They work on touch, keyboard and gamepad, for guests too.

## The techniques (16C)

The numbers are provisional, as in 16A and 16B.

| Technique | Korean | Target | Startup / active / recovery | Stamina | Damage | How it works |
|---|---|---|---|---|---|---|
| Question-mark kick | Mureumpyo chagi | head | 17 / 4 / 19 | 14 | 12 | Chambers as a front kick, then the hip turns over and the foot arcs into a high roundhouse |
| Switch roundhouse | Bal bakkwo dollyeo chagi | body / head | 14 / 4 / 19 | 13 | 12 | A scissor switch of the feet on tick 5 (the stance flips), plant, then a roundhouse with the new rear leg |
| Skipping cut kick | Kkangchung yeop chagi | body / head | 14 / 4 / 18 | 12 | 9 | A skip that closes 0.55 m in the air, a landing on the rear foot, then a lead-leg cut kick |
| Double roundhouse | Dubal dollyeo chagi | body / head | first kick: a roundhouse; second: 9 / 4 / 20 | roundhouse + 10 | roundhouse + 10 | A hop-switch from the first kick's retraction, then a roundhouse with the other leg |

- **Not turning kicks:** none of the four turns the back (`turnDegrees` 0), so Competitive gives 2 to the trunk and 3 to the head. A double roundhouse scores two ordinary events, for example 2 then 3.
- **Korean names:** *Dubal dollyeo chagi* (double roundhouse) is the common name. The other three are descriptive names (question-mark kick, foot-switch roundhouse, skipping side/cut kick). Schools name these differently, and English names are what coaches usually use.

## Architecture (16C)

- **Ids:** `questionMark`, `switchRound`, `skipCut` and `doubleRound` are appended at indices 16–19. The 5-bit codec has room up to 31.
- **Three new optional `MoveDef` fields.** All are pure data, so the simulation, rollback, replays and rendering derive the same thing from the move and the attack tick:
  - **`tell: { as, revealBefore }`:** what the technique looks like to an opponent until `revealBefore` ticks before the active window. `Fighter.telegraph` exposes it. The question mark tells `front`; the switch roundhouse tells nothing (`null`) while the feet switch.
  - **`switchAt`:** the stance flips on that attack tick, inside `Fighter.step`. The stance is already part of the snapshot and of every replay row.
  - **`followUp: { after, accept, latest }`:** the double roundhouse's second kick. See "Double roundhouse sequence" below.
- **Animation frame for stance switches:** a switching technique is authored in its final stance. `attackFrameSouthpaw(stance, move, stateTick)` mirrors by the pre-switch stance until `switchAt` and by the final stance after, so the pose doesn't jump when the stance flips. The animator and the pose lab both use it.
- **Skips and hops:** these reuse the 16B `aerial` model with `land ≤ 0`, a low hop that lands before the strike:
  - skipping cut kick: lift 0.06 m;
  - double roundhouse scissor: lift 0.1 m.
  - Travel happens only while airborne, and the strike is delivered from a planted foot.
  - `reachOf` adds the skip's travel, so the AI knows the skip reaches further.
- **Double roundhouse sequence** (one hit per attack is preserved):
  - **First press:** pressing Double outside the sequence throws an ordinary rear roundhouse, the same move, data and scoring.
  - **Window:** a second press reaching the fighter between 6 ticks before the end of the roundhouse's active window and 8 ticks after it throws the second kick. The kick starts no earlier than the tick after the first kick's last active tick.
  - **It is a new attack:** a new serial, its own stamina cost, its own contact test and its own hit, block or whiff event. Each attack still hits at most once.
  - **Early presses:** a press before the window is discarded and locks the chain for that roundhouse. Mashing gives one roundhouse, never an accidental second hit.
  - **Hitstop:** the natural moment for the second press is as the first kick lands, which is exactly when hitstop freezes the world. A follow-up press made during hitstop is now kept for after it (`Fighter.holdFollowUp`). All other presses are still dropped during hitstop, as before.
  - **Pressure:** the second kick is thrown after a hit, a block or a whiff of the first, and can be guarded.
- **Reaction side:** all three roundhouse-family techniques arrive from the attacker's right, as the roundhouse does. The skipping cut kick reacts as a side kick.
- **Combination set:** front→question-mark, round→round, side→switch roundhouse, back→double roundhouse, lead front→lead front, lead round→lead round, lead side→skipping cut kick.
  - Labels: Q·Mark, Switch, Double and Skip, with Korean second lines on the wheel.
  - The coach names the slot and adds "then again as the first kick lands" for the double.
  - When Combination is active, the practice tips cover the four techniques.
  - Replays label a double that scores as "Double roundhouse" (· Head kick).
- **AI:**
  - **Feints:** the AI sees `telegraph`, not the real move, so it reads a question mark as a front kick until the reveal, and a switch as nothing.
  - **Pool:** the question mark, switch roundhouse and skipping cut kick join the opt-in tactical pool (`aiWeight` 0.5, 0.5 and 0.15; none at White belt).
  - **Skips:** a skip from range is treated as a committed, readable entry (its expected hit chance × 0.2) and gets no lead-leg bonus.
  - **Doubles:** the second kick is never chosen on its own. After any rear roundhouse, including a combo follow-up, the AI plans the second press for the first kick's last active tick + 1 with probability combo × expanded × 0.6 (about 0.29 at Black belt).

### Why the question mark deceives (mechanically, not only visually)

The question mark is slow (head startup 17, like the slow turning kicks). A defender who saw a slow kick coming would stop-kick it. Because the AI defender reads the telegraph, it sees a front kick (startup 10) until 6 ticks before the active window. That leaves no time for a stop-kick to land first, so it guards the front kick instead.

A test uses a defender that always reads and always stop-kicks when it can land first:
- it stop-kicks an honest jumping back kick and spinning hook (`{ stops: 1, countered: true }`);
- it does not stop-kick the question mark (`{ stops: 0, countered: false }`).

A perfect reader still blocks the question mark at the high guard. The feint wins time and the stop-kick exchange, not a guaranteed hit.

### Counterplay

- **Question mark:** guard high, or stop-kick it with a fast kick during the feint (a lead roundhouse thrown 8 ticks in lands first; tested). It whiffs if the defender steps out.
- **Switch roundhouse:** the switch costs 4 ticks over the roundhouse, and the stance flip is visible. A fast lead kick during the scissor beats it.
- **Skipping cut kick:** a dash back during the skip makes it whiff (tested). A blocked skip is pushed away (pushback 3.2 × 0.6) rather than punished. That suits a distance-control kick, but it also makes the skip cheap to spam (see the sweep).
- **Double roundhouse:** guard both kicks (tested), or step back from the first kick so the second whiffs. Two attacks' stamina and a 20-tick recovery leave the attacker tired and exposed.

## Six-fighter balance sweep

`tests/balance-sweep.test.ts` runs seeded AI-vs-AI matches with no rendering:
- every pairing of the six fighters, both corners, 20 seeds: 600 matches per configuration;
- Red belt and Black belt, Arcade and Competitive.

It is skipped by default. To run it:

```
SWEEP=1 SWEEP_SEEDS=20 SWEEP_OUT=sweep.md npx vitest run tests/balance-sweep.test.ts
```

The same script was run on `main` (before 16C) as the baseline. Usage is each technique's share of all AI attacks; points or damage are averaged per attack thrown.

| Configuration | Mean round (main → 16C) | Time-outs | Low stamina (< 15) | Fighter win rates, 16C (main) | 16C share of attacks |
|---|---|---|---|---|---|
| Red belt · Arcade | 17.6 → 17.9 s | 0 → 0% (all KO) | 54% → 55% | 43–64% (44–59%) | 3.4% |
| Red belt · Competitive | 46.2 → 45.6 s | 2.5 → 2.1% | 47% → 47% | 44–56% (44–57%) | 2.3% |
| Black belt · Arcade | 27.3 → 28.0 s | 0.1 → 0% | 57% → 58% | 44–62% (45–56%) | 6.4% |
| Black belt · Competitive | 49.5 → 49.8 s | 6.3 → 7.3% | 52% → 53% | 44–54% (45–55%) | 6.3% |

| Technique (Black belt · Competitive) | Share | Hit | Blocked | Whiffed | Points / attack |
|---|---|---|---|---|---|
| Skipping cut kick | 3.8% | 38% | 39% | 9% | 0.60 |
| Double roundhouse (second kick) | 1.3% | 49% | 23% | 25% | 1.02 |
| Switch roundhouse | 0.9% | 16% | 5% | 65% | 0.34 |
| Question-mark kick | 0.3% | 8% | 2% | 73% | 0.22 |
| *for comparison:* roundhouse | 7.2% | 23% | 11% | 64% | 0.41 |
| *for comparison:* back kick | 27.4% | 22% | 22% | 18% | 0.80 |

**Findings and tuning:**
- **Skipping cut kick:** the first run had Black belt AI throwing it for about 15% of its attacks, from outside everything else's reach. Black belt Competitive rounds then ran to time 14% of the time (6% on `main`) and lasted 57 s on average.
  - The kick itself scored poorly (0.58 points per attack, mostly blocked), so the problem was AI selection, not strength.
  - Lowering its `aiWeight` alone barely helped (13% → 11%), because it was often the only option at that distance.
  - Treating the skip as a readable entry (hit chance × 0.2) and lowering `aiWeight` to 0.15 brought it to 3.4–3.8%, and round length and time-outs back near `main`.
  - With the skip disabled entirely, the figures match `main` (47.4 s, 6.6% time-outs), which confirms the cause.
- **Double roundhouse:** the second kick lands often when the first did (80–88% at Red belt), as a combination should. Each double costs two attacks' stamina: the second kick is thrown tired 15–28% of the time. At Black belt, a quarter are blocked and a quarter whiff.
- **Question mark and switch roundhouse:** the AI uses them rarely. At Black belt they mostly whiff (65–73%), as the roundhouse (64%) and front kick (59%) do. Black belts keep a distance where slow rear-leg kicks miss when the opponent steps back, and the extra startup makes this worse.
  - At Red belt they hit 29–41% of the time.
  - The AI uses their deception defensively (it reads tells) more than it exploits it.
  - Their value is mainly for human players. No retune; noted below.
- **Fighters:** no fighter is consistently strong. Each one's win rate varies by configuration, as on `main` (with 200 matches per fighter, ±7 points is within the noise), and the spread is similar to the baseline.
- **Pre-existing, not changed here:**
  - the AI's back-kick share (23–33%);
  - fighters below 15 stamina for about half of all fighting time.
  - Both are the same on `main`.

## Verification (16C)

- `npm run typecheck`: clean. `npm test`: 23 files, 377 passed (2 skipped: the gated sweep and one existing skip).
- `tests/phase16c-combination.test.ts` (33 tests) covers:
  - **ids and data:** append-only order; the golden recording of the original eight; the 5-bit codec; none is a turning kick; the strike point at impact for each height;
  - **question mark:** the telegraph and reveal tick; the arc through its anchors; hit, block and whiff; the stop-kick comparison; the lead-roundhouse counter;
  - **switch roundhouse:** the stance flips on tick 5; the telegraph is null; 2 and 3 points; the reaction side; the frame stays constant across the flip;
  - **skipping cut kick:** travel only in the air and under 5.4 m/s; it reaches a gap of 1.75 m where the lead side kick doesn't; a dash back makes it whiff;
  - **double roundhouse:**
    - a lone press throws one roundhouse;
    - a timed press throws two attacks, two hits and two serials;
    - the window's earliest tick, with each kick paying its own stamina;
    - a press during hitstop is kept (and other presses still drop);
    - mashing gives one kick, and a late press gives a fresh roundhouse;
    - it is thrown on block and whiff;
    - it only follows a roundhouse;
    - Competitive 2 + 3 and the replay label;
    - the hop's lift, travel and plant;
  - **AI:** it perceives feints; it never picks the second kick on its own; it throws doubles only from its roundhouse; the new share stays under 30%; none at White belt;
  - **replay and rollback:** rows reproduce stance, tick, attack and lift; a mid-double snapshot and restore are exact; two rollback peers trading the new techniques and timed doubles over a lossy link end identical, with no desyncs;
  - **Combination set:** the mapping, Core, Precision and Rotation unchanged, keyboard, gamepad and touch slots, and the coach hints.
- `npm run build` and the `server/` typecheck pass.
- `node scripts/dev/technique-set-check.mjs <url>`: 17/17 on the dev server. New checks:
  - the Kick button shows Double;
  - one tap throws a roundhouse, and a second tap as it lands throws the second kick;
  - the wheel lists the Combination techniques;
  - the classic Side button throws the switch roundhouse, which switches stance.

Pose lab (side and three-quarter). The columns show each technique's own phases: feint and reveal, switch and plant, or takeoff, in the air and landing.

![Pose lab 16C, side](phase16/pose-lab-16c-side.jpg)
![Pose lab 16C, three-quarter](phase16/pose-lab-16c-quarter.jpg)

The Combination set on the compact wheel:

![Combination wheel](phase16/combination-wheel.jpg)

## Deviations (16C)

- **Double roundhouse id:** the second kick has its own `AttackKind` (`doubleRound`, "Double roundhouse (second kick)"). The discovery document suggested "a sequence, not a new AttackKind".
  - It is still a deterministic sequence of two ordinary attacks.
  - The id gives the second kick its own data (startup from the retraction, the hop, `switchAt`) and lets the input slot, codec, replays and mastery name it.
  - Out of sequence, the same press throws the plain roundhouse.
- **Hitstop and follow-up presses:** follow-up presses now survive hitstop (above). This is the only change to input timing, and it only applies to the new follow-up kind.
- **Korean names:** three are descriptive coinages (see the technique table).

## Known limitations (16C)

- **Balance:** numbers remain provisional. The sweep measures AI-vs-AI play, not human play.
- **AI use of the feints:** the AI rarely benefits from the question mark and switch roundhouse at Black belt, where they mostly whiff (see the sweep).
- **AI learning:** the AI's `learn()` records the telegraphed technique (front) for a question mark, so habit-reading treats it as a front kick.
- **Advanced drills:** a double's second kick counts as an attempt of its own, so a drill can see it as an early attempt.
- **Skips on block:** a blocked skipping cut kick is pushed off rather than punished. Human players may find it cheap at range.
- **Switch roundhouse stance:** the switch roundhouse and the double's second kick end in the switched stance. Players switch back with the stance switch.
- **Fighter size:** strike geometry is shared across fighter sizes, as for every technique.
- **Real phones:** observations are pending production testing.
