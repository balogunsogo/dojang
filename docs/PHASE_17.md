# Phase 17 — Fighter Customization & Friend Challenges

Phase 17 is split in two: **17A: Fighter Customization** and **17B: Friend
Challenges** (best-of-five series, rivalry history and result cards). 17B is
stacked on 17A.

---

## 17A — Fighter Customization

Players can change each fighter's hair, facial hair, dobok, trim, headgear,
gloves and foot protectors. A live preview on the menu stage shows every
change at once and can be turned. Each fighter has three preset slots.
Eight rewards are earned through training, belts and the Dojang Open.
Everything is cosmetic.

![Customize, desktop](phase17/customize-desktop.jpg)

### What the player sees

- **Choose fighter → Customize {name}** (button, or the **C** key). The
  screen has the same shell, scrim and type as Choose fighter, and the
  fighter stands on the live menu stage behind it.
- **Tabs:**
  - **Hair:** style, tied back, colour, facial hair.
  - **Dobok:** colour, trim. A line restates that the belt shows the earned
    rank.
  - **Gear:** headgear, gloves, foot protectors. A note explains corner
    colours.
  - **Presets**
  - **Rewards**
- **Option chips** use the Segmented pattern: a radio group where the arrow
  keys move and skip locked items. A locked chip shows a lock, and its slot
  says how to earn it ("Gold: win The Dojang Open to unlock.").
- **Preview:**
  - Drag anywhere off the panel, or use the ↺ ↻ buttons, to turn the
    fighter.
  - **Headgear** toggles between the bare-head view (hair, face) and the
    match view (headgear, rim, ear pads).
  - In the locker shot the player's fighter holds its stance and doesn't
    shadow-spar.
- **Saving:** every change is worn and saved immediately. **Reset look**
  returns to the fighter's designed look.
- **Presets:** three slots per fighter.
  - **Save current look** / **Save over** stores the look in a slot.
  - **Equip** wears a preset. The preset in use shows **Wearing**.
  - **Delete** clears a slot.
- **Phones:**
  - **Portrait:** the stage stays visible in the top ~36%. Back, turn and
    headgear controls sit in a top row.
  - **Landscape:** the panel sits on the left, about 440 px wide, with the
    fighter on the right.
  - Chips are 40 px tall in portrait and 34 px in landscape. **Done** and
    **Reset look** share one row.

| Portrait | Landscape |
|---|---|
| ![Portrait](phase17/customize-portrait.jpg) | ![Landscape](phase17/customize-landscape.jpg) |

All six fighters with chestnut hair, crimson trim and white foot protectors.
Each keeps its own look:

![Six fighters](phase17/six-fighters.jpg)

### Catalogue

The colours are a short approved list with no free colour picker, so every
look still reads as a Taekwondo athlete in a real dobok.

| Slot | Options (reward in brackets) |
|---|---|
| Hair style | Crop, Coily, Side part, Sleek, Fringe, Cornrows (the existing six scalp styles) |
| Tied back | None, Ponytail, Bun, Braid. Only compatible ones are offered: crop → none; coily → none, bun; part / sleek / fringe → none, ponytail, bun; cornrows → none, braid |
| Hair colour | Natural (fighter's own), Black, Espresso, Chestnut, Auburn, Honey, Silver *(ten wins)* |
| Facial hair | Clean-shaven, Stubble, Short beard. Offered on Jae, Tunde and Min-jun, whose face masks have a tuned jaw-shadow zone. Tunde's default is his designed beard |
| Dobok | Competition white (each fighter's own off-white), Ivory, Black *(Green belt)* |
| Trim | Plain, Black, Navy, Crimson *(Yellow belt)*, Gold *(first Dojang Open title)*. Covers the collar and lapel, the wrap edge, and the sleeve, trouser and jacket hems |
| Headgear | Corner colour, White, Black *(all four target challenges)*, Gold *(three Dojang Open titles)* |
| Gloves | Corner colour, White, Black *(all three combination drills)* |
| Foot protectors | Graphite, White *(first sparring win)* |

**Rewards** (the Rewards tab lists all eight with their source and status):
first victory, ten wins, Yellow belt, Green belt, target sweep, combination
mastery, first championship, three-time champion.

- **Earning:** each reward is an existing Phase 14 achievement, so unlocks
  are a pure function of the folded profile (`unlockedRewards(view)`).
  Nothing new is stored or synced to unlock them, and they follow the player
  to every device.
- **Progress reset:** a reset clears non-Open achievements, as in Phase 14.
  Locked items are then worn as the slot default. The stored choice is kept
  and returns once the reward is earned again.

![Rewards](phase17/customize-rewards.jpg)

### Rules the design keeps

- **Purely visual.**
  - A look reaches only `createCharacter` (vertex colours and which hair
    pieces are built) and the replay meta.
  - The simulation, rules, AI, input, netcode, training, tournament and
    progression code never import `src/game/cosmetics/`; a test enforces
    this.
  - Group scale, skeleton, clips, hitboxes, scoring and timing never depend
    on it.
  - The Phase 16 core-technique fingerprint still matches the golden values
    recorded on main.
- **The belt is earned.** A look has no belt field. The belt colour still
  comes from `GameSession.beltOf()`: progression for the player,
  AI_BELT for opponents.
- **Corners stay recognizable.**
  - In Competitive (the Open included) and in every match against a friend
    (couch or online), the headgear and glove shells stay the corner's
    red/blue. A chosen colour moves to the headgear's rolled rim, the
    ear-pad rings and the glove cuffs.
  - In Arcade vs AI and Training the chosen colour is the shell, and the
    corner colour becomes the accent.
  - The hogu is always the corner colour.

  ![Corner lock: Training (left) shows white headgear; Competitive (right) keeps the blue shell with a white rim](phase17/corner-lock.jpg)
- **Existing players see no change.**
  - Every fighter's default look resolves to exactly the Phase 10 values:
    hair, off-white dobok, corner gear, graphite foot protectors and
    Tunde's beard (tested).
  - The trim bands widen only when a trim is chosen, so `gear.ts` output
    for the default look is the same as before.

### Architecture

```
src/game/cosmetics/
  catalogue.ts   options, swatches, fits, rewards (data only)
  wardrobe.ts    Loadout / Wardrobe types, defaults, sanitize + fit, unlocks, effectiveLoadout
  look.ts        resolveLook(id, corner, loadout, cornerLock) → Look (sRGB hex for the renderer)
src/game/render/
  characterFactory.ts  createCharacter(..., { headgear, look }): paints the base mesh and passes colours to gear.ts
  gear.ts               GearColors gains trim, headgearShell/Accent, gloves/glovesAccent, feet (all optional)
src/game/profile/
  local.ts      per-owner key dojang.wardrobe.<owner>.v1; SyncMeta.wardrobeVersion / wardrobeDirty
  profile.ts    wardrobe, setWardrobe (local first, queued when signed in), adoptWardrobe, carryWardrobe, unlocked()
  cloud.ts      getWardrobe / putWardrobe (player_cosmetics, versioned)
  sync.ts       step 3b: push a dirty wardrobe or pull a newer version; conflict → most recent edit wins
src/store/useWardrobe.ts   UI store (equip, presets) + useLockerPreview (headgear toggle, yaw)
src/game/menu/MenuStage.ts 'locker' shot; look-aware cache key; previewYaw; setPreviewHeadgear
src/ui/Locker.tsx          the Customize screen
supabase/migrations/20261224000000_phase17_cosmetics.sql
```

- **Reuse:**
  - The same mannequin, `buildGear` geometry, hair builders, face mask,
    MenuStage, lighting, ScreenShell, Segmented pattern, profile owner model
    and sync engine.
  - No parallel character editor, renderer or storage system.
- **Rendering cost:**
  - A look is vertex colours on the existing two skinned meshes per fighter.
  - No new draw calls, materials, textures or meshes. Hair styles reuse the
    existing scalp cap and back pieces.
  - Changing an option rebuilds one fighter's geometry: the same
    `createCharacter` call as switching fighters, about the cost of one
    menu fighter swap.
  - MenuStage keys its LRU cache by look, so memory stays bounded by the
    existing `CACHE_MAX` (10 instances).
- **Matches:**
  - MatchScreen passes the local player's look for their corner. GameSession
    resolves both corners' looks (with the corner lock) and hands them to
    `createCharacter` and the replay meta.
  - Replays render the looks the fighters wore; older replays fall back to
    the defaults.
- **Startup bundle:** the App chunk grows 9.9 kB (3.4 kB gzipped).
  The Customize screen ships in the App chunk; the cloud code is still
  lazy-loaded, and guest startup loads none of it (identity-check).

### Storage and sync

- **Guests** keep their wardrobe in `localStorage` under the per-owner key
  `dojang.wardrobe.guest:<uuid>.v1`. It survives a refresh and is read and
  validated with `sanitizeWardrobe` on every load. Signing out to a fresh
  guest starts from the defaults (the same model as progress).
- **Signed-in players** also sync one row in `public.player_cosmetics`:
  - **The migration is additive.** It creates a new table only; no existing
    table, row or policy is changed.
  - **Columns:** `user_id` (primary key, cascades on account deletion),
    `wardrobe` (jsonb, must be an object of at most 16 KB), `version`,
    `schema_version`, `updated_at`.
  - **Writes are versioned:** a trigger requires `version = old + 1`, as for
    `open_state`.
  - **RLS:** owners can select, insert and update their own row. There is no
    delete policy, and `anon` gets nothing.
- **Sync:**
  - **Engine:** the existing engine (same timers, backoff and "never during
    a match" rule) adds step 3b. A dirty wardrobe is written with the last
    seen version; otherwise a changed server version is adopted.
  - **Conflicts:** the most recent edit wins (by the wardrobe's
    `updatedAt`). An older local change yields to a newer one from another
    device, and a newer local change is written over an older server copy.
  - **Errors:** a failed wardrobe write leaves the change queued and never
    touches progress events.
- **Connecting:**
  - A guest's customised wardrobe is carried to the account and written
    with the same conflict rule, so a look changed later on another device
    still wins.
  - An empty guest wardrobe is never uploaded.

### Tests and checks

| Check | Result |
|---|---|
| `npx tsc -b`, `npm run build` | pass |
| `npx vitest run`: 25 files (1 skipped) | 394 passed, 2 skipped. New `tests/cosmetics.test.ts` (17 tests): catalogue and reward mapping, sanitize and compatibility, locked-item fallback, unlocks from achievements, corner lock both corners, no belt in a look, an import guard on simulation, AI, netcode and progression, GameSession's use of looks, golden core fingerprint, guest persistence and owner isolation, corrupt data, connect carry-over, second-device download, conflict both ways, failed write keeps the queue |
| `server/` `tsc --noEmit` | pass |
| `scripts/dev/customize-check.mjs` (new) | 24/24 guest. 28/28 with `--cloud` against the fake Supabase build: all six fighters on desktop, locked items, compatibility, turning, headgear preview, presets, rewards, reload persistence, Training and Competitive start with a look, phone portrait and landscape layout and touch, guest look uploaded on connecting, second device receives it, edit syncs as version 2 |
| `technique-set-check` | 17/17 (all twelve Phase 16 techniques) |
| `identity-check` (Phase 14 sign-in and sync) | 21/21 |
| `replay-check` | 36/36 |
| `open-check` (Dojang Open) | 48/48 |
| `couch-check` | 6/6 |
| `online-check` (two browsers, local `wrangler dev`) | 25/25 |
| `select-check` | 17/19. The two landscape "nothing scrolls" checks fail identically on `main` (3c0d3c8) in this environment; they are not caused by this phase |

### Live checks that remain (production Supabase)

The cloud path was verified against the fake Supabase (`scripts/dev/fakeSupabase.mjs`)
and `MockCloud`. After the migration is applied to the real project:

1. Apply `20261224000000_phase17_cosmetics.sql` (`supabase db push`). Confirm
   that no existing table changed and that `player_cosmetics` has RLS
   enabled with three policies.
2. Sign in on two devices, change a look on one, and confirm it appears on
   the other after focus or within the 5-minute poll.
3. As a second account, confirm that `select * from player_cosmetics`
   returns only that account's row. Signed-out (`anon`) requests must be
   refused.
4. Confirm that an oversized or non-object `wardrobe` is rejected by the
   check constraint.

### Known limitations

- **Online opponents** see the other player's default look. Looks aren't
  sent over the netcode in 17A (to keep the room protocol unchanged). Each
  device shows its own player's look, with the corner lock applied. 17B can
  add looks to the room config.
- **Couch:** only player 1 (Chung) wears their look. Player 2 uses the
  fighter's default.
- **AI opponents** (Sparring, Training and the Dojang Open) always wear
  their default looks.
- **Facial hair** is offered on three faces only. The other face masks have
  no tuned beard zone; adding one is a face-art task, not a catalogue
  change.
- **No preset names:** presets are named "Preset 1–3" and can't be renamed
  in the UI (the data model accepts names up to 20 characters).
- **Turning** uses drag or the ↺ ↻ buttons. There is no keyboard shortcut,
  because the arrow keys belong to the option chips.
- **Trim colour** on the trouser hems reads darker under the dojang's warm
  key light than its swatch.

---

## 17B — Friend Challenges

An online room is now a **challenge**: a best-of-five series against one
friend (first to three wins), with best of three and a single match still
available. Each game is an ordinary online match on the existing room
server, lobby, invite links and rollback netcode; the series sits on top.

![Series result](phase17/challenge-result.jpg)

### What the player sees

- **Play a friend → Online** adds a **Challenge** choice: **Best of 5**
  (default), **Best of 3**, **Single**. The room code and invite link work
  as before, and guests (not signed in) can host or join.
- **Lobby:**
  - Each player's corner is shown ("Blue corner" / "Red corner").
  - **Swap corners** works from either side (the host applies it).
  - Before the first game the host can still change the format. After
    that the lobby shows the series track instead.
  - **Restart series** asks the friend to go back to 0–0; both must agree.
- **In a match:** a small badge under the connection dot shows the game
  number and series score ("Game 3 · 1–1").
- **After each game:**
  - The title says who won the game ("You win game 2").
  - A track shows one mark per game (won, lost, drawn, next) with the
    rounds, plus the leader ("You lead 2–1", "Level 1–1").
  - **Next game** starts when both agree; corners swap. **Restart
    series**, **Back to lobby** and **Leave** stay available.
- **When the series is decided:**
  - The title becomes "You win the series" / "Hosty wins the series", with
    the series score.
  - A **result card** preview appears with **Download card**, and
    **Share card** where the device can share images.
  - **Rematch** starts a new series when both agree; corners swap.
- **Rivals** (from Play a friend · Online) lists each friend with the
  series and game record and the date last played. Opening a friend shows
  every series (won, lost, drawn, unfinished), and each one can export its
  card again.
- **Rejoining:** after a reload or a lost connection, Play a friend · Online
  offers **Rejoin** for the unfinished challenge ("Best of 5 against Hosty ·
  Hosty leads 1–0"). Opening the invite link again rejoins it too.
  **Discard** records it as unfinished.

| Lobby | Rejoin after a reload |
|---|---|
| ![Lobby](phase17/challenge-lobby.jpg) | ![Rejoin](phase17/challenge-rejoin.jpg) |

After game 1 of the series:

![After game 1](phase17/challenge-game.jpg)

| Rivals | Rivals on a phone |
|---|---|
| ![Rivals](phase17/rivals.jpg) | ![Rivals, phone](phase17/rivals-phone.jpg) |

The exported card (1200 × 630):

![Result card](phase17/result-card.png)

### Rules the design keeps

- **Only confirmed results count.**
  - GameSession reports an online match only once every input up to its end
    is confirmed and no correction is pending (`netFrame`), so a predicted
    or rolled-back result never reaches the series.
  - Each result is keyed by the room's match id. A second report of the same
    match (the other peer, a re-simulation, a reconnect) changes nothing, and
    so does a result for any match other than the one being played, or a
    result after the series is decided (tested).
  - A drawn game doesn't count toward either player. After nine games a
    level series is drawn.
- **Both peers agree.** The host decides which series is running (its id).
  On every connection and after every result the two copies are merged by
  match id, with the host's copy winning a disagreement. Results come from
  the same deterministic simulation, so in practice they never disagree.
- **Disconnects:**
  - **A brief drop mid-game** reconnects as before, and the game continues.
  - **Away for more than 15 s mid-game:** the game is dropped without being
    counted. Both players go back to the lobby with the series and room
    kept, and a notice says so.
  - **A reload or a closed tab:** the challenge (room code, role, series,
    match numbering, corners) is kept on that browser for 2 hours. Rejoining
    reopens the same room; the host keeps its room code. The other player is
    sent to the lobby at once (the unfinished game can't be completed), and
    the two series copies merge.
  - **Expired or closed rooms:** the room server's existing rules still
    apply. An invite stays open for 30 minutes, and a room closes 2 minutes
    after its host leaves. Rejoining a closed room shows the existing
    "doesn't exist / has closed" message, and the saved challenge is
    dropped.
  - **Abandoned series:** a series left unfinished (leaving, a closed room, a
    restart part-way, Discard) is recorded in Rivals as **Unfinished** if
    any game was played. If the same series is later finished, the finished
    record replaces it.
- **Privacy:**
  - Friends are identified by an opaque random id (`rid`), created per
    player and shared through the account when signed in. It is never an
    account id or e-mail, and never the room's client id, which works as the
    room credential and is still sent only to the room server.
  - Cards contain only the nicknames the players chose, fighters, game
    scores, format and date. They never include the room code, invite link,
    ids or connection data, and Share sends the image without a URL
    (tested).
  - Nicknames are cleaned of control and bidi characters before they are
    stored or drawn.
- **Simulation untouched:** the series lives in the lobby protocol and UI.
  Rollback, snapshots, the input codec, combat, rules, AI and progression
  don't import it (tested). Each game still records progress as before:
  a friend win counts toward the Yellow belt's "win a match".
- **Version compatibility:** `NET_PROTOCOL` goes from 2 to 3, so a 17A
  client and a 17B client are refused before a match ("both of you, please
  refresh"), as the room server already does. The room server itself is
  unchanged.

### Architecture

```
src/game/challenge/
  series.ts    Series, GameResult (by role: host 'h' / guest 'g'), addResult (dedupe by match id), merge, winner, sanitize
  rivalry.ts   SeriesRecord (this player's view), upsert/merge by series id, head-to-head summary, sanitize
src/game/netplay/NetClient.ts
               series state + messages: series, restart, swap, corner; recordResult; requestRestart; swapCorners;
               resume(saved); forfeit → lobby (series kept); saved challenge (dojang.challenge.v1)
src/ui/MatchScreen.tsx   onMatchEnd (confirmed) → net.recordResult({ n: matchId, winner, rounds, points, fighters })
src/store/useChallenge.ts  records each series in the profile when decided, or as unfinished when it ends early
src/game/profile/        rivals per owner (dojang.rivals.<owner>.v1), sync step 3c, cloud get/putRivals
src/ui/Challenge.tsx     SeriesTrack, SeriesBadge, CardActions, ResumeChallenge, RivalsPanel
src/ui/resultCard.ts     cardModel (the whole input to drawing), drawCard (Canvas 2D), download, share
supabase/migrations/20261224120000_phase17_rivalries.sql
```

- **No new dependencies.** The card is drawn with the Canvas 2D API in the
  game's own type and colours (ink, brass, chung blue, hong red).
- **App chunk:** grows 17.7 kB (5.8 kB gzipped) over 17A.

### Storage and sync

- **Guests** keep Rivals in `localStorage` under the per-owner key.
- **Signed-in players** also sync one row in `public.player_rivalries`, with
  the same rules as 17A's table:
  - **Additive migration:** a new table only.
  - **Columns:** `user_id` (primary key, cascades on account deletion),
    `rivals` (jsonb, an object of at most 128 KB), `version`,
    `schema_version`, `updated_at`.
  - **Versioned writes:** a trigger requires `version = old + 1`.
  - **RLS:** owners can select, insert and update only their own row. There
    is no delete policy, and `anon` gets nothing.
- **Merging:** records merge by series id (a union), so two devices that
  each recorded a series both keep both. Nothing is lost to a
  last-write-wins rule.
- **Connecting:** a guest's history joins the account's. The account's
  `rid` is kept, so a player has one identity across devices.
- **Errors:** a failed write leaves the records queued and never touches
  progress events.

### Tests and checks (17B)

| Check | Result |
|---|---|
| `npx tsc -b`, `npm run build` | pass |
| `npx vitest run` | 413 passed, 2 skipped (26 files). New `tests/challenge.test.ts` (19 tests): series rules for every format, dedupe by match id, no counting after the decision, draws, merge and sanitize. **Two NetClients over a fake room server:** a full best of five with alternating corners and a rematch series, results for other matches ignored, a mid-game drop that keeps the series followed by a guest rejoin, a host reload that keeps the room and match numbering, swap corners and the format guard, expired rooms. **Also:** rivalry records from both sides, finished beating unfinished, merges, malformed data, card privacy, the share call never carrying a link, guest-to-account carry, two devices merging, failed writes staying queued, and the import guard. The Phase 16 protocol test now accepts protocol 2 or later. |
| `server/` `tsc --noEmit` | pass (server unchanged) |
| `scripts/dev/challenge-check.mjs` (new; two browsers, local `wrangler dev`) | 25/25: a real best of five played to 3–1 (games won on a health lead at time-out, no game hooks), each game counted once on both screens, the game badge, per-game results and leader, swap corners, rejoin after a reload (series kept on both sides), corners swapping on Next game, card preview, PNG download, native share with an image and no link, no room code on the card, a rematch series at 0–0, a closed tab mid-game (game not counted, back to the lobby, series kept), Rivals head-to-head and card export, no room code in stored history, phone layout, no page errors. Takes about 13 minutes. |
| `online-check` | 25/25 |
| `replay-check` 36/36, `open-check` 48/48, `technique-set-check` 17/17 (all 12 Phase 16 techniques), `identity-check` 21/21, `customize-check` 24/24 (and 28/28 with `--cloud`), `couch-check` 6/6 | pass |

### Live checks that remain (production)

1. Apply `20261224120000_phase17_rivalries.sql` (`supabase db push`) and
   confirm RLS with three policies, as for `player_cosmetics`.
2. Deploy the site and the room server together. The room server is
   unchanged, but clients on protocol 3 refuse protocol 2 peers until both
   refresh.
3. On two real devices (one on mobile data), play a best of five, reload one
   device mid-series and rejoin, and share a card from a phone's share
   sheet.
4. Signed in on two devices, finish a series on each and confirm Rivals
   shows both everywhere.

### Known limitations (17B)

- **Online only:** challenges are online-only; couch play keeps single
  matches.
- **Rejoining as host:** the host can rejoin only from the same browser (the
  room's host id is per browser). If the host is away for more than 2
  minutes the room closes, and the guest's saved challenge then ends as
  unfinished.
- **Stale rejoin offer:** a series abandoned on one device isn't known to
  the other until it next leaves or discards. The other device's Rejoin
  offer stays until it expires (2 hours).
- **One friend id per browser profile for guests:** clearing site data
  creates a new id, so a friend's Rivals shows that player as a new rival.
- **Cards are drawn on the device:** they use the game's web fonts once
  loaded, else the system serif and sans fonts.
- **Looks online:** the opponent's 17A look still isn't sent over the room
  protocol.
