# DOJANG — Phase 14 Design Handoff: Player Identity, Cloud Progress & Achievements

**Status:** approved design, ready to implement.
**Base:** `main` at `c6466b8` (Phase 13 arenas merged).
**Audience:** the engineer, or the Claude Code session, building Phase 14.

This document stands alone: you don't need the design conversation or access to the Design canvas.

- Every board is exported to `screens/` as PNG at 2×.
- The two clickable prototypes and every board's source are in `source/` (`.dc.html`).

> **No production code was changed in this phase.** Everything here is a specification.

---

## 1. Summary

**Play first. Save when you're ready.** DOJANG stays fully playable without an account. A player can optionally connect with an **email verification code** or **Continue with Google**. After that, their belt, records, achievements and Open history follow them to any device.

What changes:

- The Home footer gains a small save-status line.
- **“Belt progression” becomes “Progress”**: one wide screen with five sections (Overview, Belts, Statistics, Achievements, Techniques).
- New short screens:
  - two sign-in screens (email, code);
  - a Google return state;
  - a reconciliation screen, shown only when it's needed;
  - an Account screen.
- A once-only, optional invitation after the **first belt promotion** and after the **first championship**.

### Approved decisions

1. Rename “Belt progression” to **Progress**, with belts as one section inside.
2. The save status appears in the Home footer and in Progress only. Nothing appears during gameplay.
3. Merging is automatic wherever it is safe. Completed training, achievements, personal bests and verified progression are always preserved. The player is asked only about a **genuine conflict**: two active Dojang Opens, or earlier totals that cannot be safely reconciled.
   - **Engineering correction (mandatory):** adding device totals is *not* enough to prevent double counting. Phase 14 uses **unique progression events with server-side deduplication**, plus a **safe one-time legacy-save migration**.
   - The design never promises that all historical statistics can always be combined automatically.
4. The invitation shows once after the first promotion and once after the first championship. Once dismissed, it never repeats. Players can always connect from Progress.
5. There are **17 achievements**. Mastery has four levels: **Learning, Practised (25), Confident (100), Mastered (250)**. These are starting thresholds, not permanent balancing.

### Non-negotiables

- Guest play is completely unrestricted: Arcade, Competitive, Training, The Dojang Open, couch play and online play all work without an account.
- All existing local progress is preserved during connection. Existing storage keys are not deleted.
- Signing out or switching accounts never mixes two players' data.
- “Saved across devices” is shown **only after server acknowledgement**.
- Belt requirements (`BELT_REQUIREMENTS` in `progress.ts`) are **unchanged**.
- New statistics are clearly labelled as starting in Phase 14.
- There are no cloud calls in the combat simulation, and play never waits on the network.
- Replay video stays local and session-only.
- No dashboard aesthetic.
  - No cards, badges, chips or tooltips (DESIGN_SYSTEM.md, “Do not add”).
  - Brass is used only for the primary button, the focus ring and the current-item tick.

---

## 2. What the current code gives us

- **`src/game/progress/progress.ts`** holds the `Progress` type in `dojang.progress.v1`:
  - `fighter`, `belt` (white → yellow → green);
  - `completed[]`;
  - `records{activity: completions, attempts, bestAccuracy, bestScore, bestTime, bestCombo}`;
  - `landed{AttackKind: count}`, which is incremented **only by training** (`recordTraining`);
  - `matches{played, won, wins{easy,normal,hard}, friendWins}`.

  It also has `migrate()`, `loadProgress`/`saveProgress`, `BELT_REQUIREMENTS`, `checkPromotion`, `recordTraining`, `recordMatch` and `recordFriendMatch`.
- **`src/game/tournament/tournament.ts`** holds `TournamentSave` in `dojang.tournament.v1`: `active`, `history` (capped at 20) and `totals{entered, titles, best}` (never capped).
- **Settings** live in `dojang.settings.v1`. They are device-local and **are not synced** in Phase 14.
- **The online nickname** lives in `dojang.nick`. It is unrelated to accounts and stays unchanged.
- **Not recorded today:** knockouts, techniques landed in matches, head kicks in matches, counters, per-match dates.
  - `CombatWorld` already emits `ko`, `hit` and `block` events, so the new metrics can be counted from now on without touching the simulation.
- **UI** lives in `Menu.tsx`:
  - `Home` has the footer `.player` line;
  - `BeltProgression` has the ladder, the requirement bars, the record caption and Reset;
  - `ScreenShell` has a `.wide` variant, 820 px, used by Settings.
- **Kit** (`kit.tsx`): `MenuList`, `PrimaryButton`, `QuietButton`, `BackButton`, `Segmented`, `OptionRow`, `GroupLabel`, `BeltMarker`, `Hints`, `useGamepadNav`.

---

## 3. Experience architecture

```
Home ──(footer: save status)──────────────────────────────────────────────┐
  └─ Progress (was “Belt progression”)                                     │
       ├─ Overview ── save block ── [guest] Save my progress → Connect      │
       │                          └ [member] Account                       │
       ├─ Belts (existing ladder, unchanged requirements)                  │
       ├─ Statistics · Achievements · Techniques                           │
       └─ Account ── Sign out (inline confirm) · Switch account · …        │
Connect ── email → Code ── verify ─┐                                       │
        └─ Continue with Google ── redirect ── Return (“Signing you in”) ──┤
                                   ├─ account empty → upload → Connected   │
                                   ├─ device empty  → download → Restored  │
                                   ├─ both, no conflict → auto → Combined  │
                                   └─ both, conflict → Bring your progress │
                                        together (1–2 questions) → Combined┘
Result panel (first promotion) / Champion screen (first title) → inline invitation (once each)
```

- **Back from any sign-in screen returns to Progress.** Nothing blocks play, and every error states that progress is safe.
- **After sign-in, the player returns to where they started.** That is Progress, or the Home footer link, or the result panel's “Save my progress”, which returns to Progress. Store the return target before the Google redirect (§7.3).

---

## 4. Screens

All boards are in `screens/`. Desktop is 1440 × 900, with a 96 px edge, a 56 px top and bottom inset, and the live hall behind.

| # | Screen | Board(s) |
|---|---|---|
| 1 | Guest Progress overview | `P14ProgressGuest`, empty: `P14ProgressEmpty` |
| 2 | Connected Progress overview | `P14Connected`, `P14ProgressConnected` (restored) |
| 3 | Account connection entry | `P14Connect` |
| 4 | Email entry and its states | `P14Connect`, `P14AuthStates` (top row) |
| 5 | Verification code and its states | `P14Code`, `P14AuthStates` (bottom row) |
| 6 | Google return / cancelled | `P14GoogleReturn`, `P14GoogleCancelled` |
| 7 | Connection successful | `P14Connected` |
| 8 | Cloud progress restored | `P14ProgressConnected`, `P14FlowMobile` |
| 9 | Reconciliation | `P14Merge`, `P14MergePortrait` |
| 10 | Offline with pending sync | `P14HomeWaiting`, `P14ProgressOffline` |
| 11 | Sync failure and retry | `P14ProgressFailed`, `P14SyncStates` |
| 12 | Account settings and sign-out | `P14Account`, `P14SignOut` |
| 13 | Statistics | `P14Stats` |
| 14 | Achievements | `P14Achievements` |
| 15 | Technique mastery | `P14Techniques` |
| 16 | Guest milestone invitation | `P14Invite` (first promotion), `P14InviteChampion` (first title) |
| — | Belts section | `P14Belts` |
| — | Home | `P14HomeGuest`, `P14HomeWaiting` |
| — | Responsive | `P14ProgressTablet`, `P14ProgressLandscape`, `P14CodeLandscape`, `P14CodeSmall`, `P14ProgressPortrait`, `P14ConnectPortrait`, `P14CodePortrait`, `P14MergePortrait` |
| — | System | `P14Direction`, `P14SyncStates`, `P14Components`, `P14AuthStates` |
| — | Clickable flows | `P14FlowDesktop` (1440 × 900), `P14FlowMobile` (390 × 844) |

### 4.1 Home

- The footer reads: `Amara Okafor  ▬ Yellow belt · ○ Saved on this device`.
  - The status is `SaveStatus` (§9) at 14 px, after a faint middot. It is muted, except “Saved across devices” in fg and “Could not sync” in warn.
- The menu-2 item **“Belt progression” becomes “Progress”**. Its description keeps today's logic: “2 of 4 toward green belt” / “Every milestone complete”.
- The existing `saveFailed` warning (storage blocked) remains. The status then reads “Saved on this device” only if the local save succeeded. Otherwise the existing warning text shows.

### 4.2 Progress (ScreenShell `.wide`, 900 px content)

**Header:**

- Back is “← Menu”, then the title is “Progress”.
- An identity row follows: fighter name (600), `BeltMarker`, belt name (muted), a faint middot, then `SaveStatus`.
- A one-off status line (§10 copy) sits under the identity row when needed. It is surface-filled, 14 px, `role=status`, and stays until the player leaves the screen.

**Section tabs:** `role="tablist"` with Overview · Belts · Statistics · Achievements · Techniques.

- Selected: fg text plus a 2 px fg underline. Others: muted.
- ←/→ moves and selects. On a gamepad, LB/RB switch sections. On phones the tabs scroll horizontally, and the phone label for Statistics is “Stats”.

**Overview** has two columns: content and a 300 px right column.

- **Numerals** (Plex 600, 32/40, tabular), each with a 13/600 muted label and a 13 px muted subline:
  - Matches: played, with “N won · P%”;
  - Training: completed of 9;
  - Championships: titles, with “from N Opens”;
  - Achievements: earned of 17.
- **Next milestone:** the existing requirement rows with their real labels, status and a 2 px bar spanning the row. Done rows are muted.
- **Save block** (right column, above a 1 px line):
  - **Guest:** `SaveStatus local` + “Connect an account to keep your belt, records and achievements on any device. Nothing changes in the game, and you can keep playing as a guest.” + `QuietButton` “Save my progress →”. This is not brass and never a primary.
  - **Member:** `SaveStatus` + time (“· just now”, “· 2 minutes ago”), the email and sign-in method, and `QuietButton` “Account”.
  - **Offline / failed:** see §8.
- **Footer:** quiet “Go to training” (“Start training” for a new player), plus Hints (←→ Section, Esc Back).
- **Empty state** (new player):
  - Numerals read 0, “0 / 9”, 0, “0 / 17”.
  - The Matches subline reads “Your first match is one tap away”, and the Championships subline reads “No Opens yet”.
  - The Yellow belt requirements show at 0.
  - The save block is as for a guest.

**Belts:** the existing `BeltProgression` content moves here unchanged.

- It keeps the ladder, the next-milestone requirement panel and the caption “Belts are gameplay milestones inspired by Taekwondo training, not an official grading.”
- Footer actions: “Go to training” and “Reset progress” (as today, via its existing confirm).
- **Reset only resets the current owner's local profile.** If the player is connected, its copy reads “Reset belt, records and match history on this device and in your account?”. A connected reset is a `progress.reset` event, so other devices reset too. This is mandatory, so that a reset can't be undone by the next sync.

**Statistics, Achievements, Techniques:** §5.

### 4.3 Connect (“Save your progress”) — 460 px column

- Back is “← Progress”.
- Title: “Save your progress”.
- Body: “Connect an account to keep your belt, records and achievements on any device. No password, and nothing changes in the game.”
- **Email field** (`AuthField`): label “Email”, placeholder “you@example.com”, `type=email`, `autocomplete=email`, `inputmode=email`, autofocus on desktop (not on touch).
- **Primary:** “Send code” (Enter). It is disabled until the input looks like an email.
- A divider with “or”, then **Continue with Google** (§7.3).
- Caption: “We use your email only to sign you in. Google shares your name and email with DOJANG; nothing else.”
- Footer: quiet “Keep playing as a guest”, which returns to Progress.

### 4.4 Code (“Check your email”)

- Back is “← Email”. Title: “Check your email”.
- Body: “We sent a 6-digit code to **{email}**. Enter it here; you can paste it too.”
- **`OtpInput`:** six cells drawn over one real input, with a 10 px gap and an extra gap after the third digit.
- Caption: “The code works for 10 minutes.”
- Quiet actions:
  - “Resend code”, disabled with a countdown hint (“0:42”) for 60 s;
  - “Use a different email”.
- **Primary:** “Verify”. It is disabled until there are 6 digits, and **auto-submits when the sixth digit arrives**, whether typed or pasted.
- States: verifying, incorrect, expired, too many attempts, new code sent, pasted (board `P14AuthStates`; copy in §10).

### 4.5 Google return (“Signing you in”)

- Shown on the redirect back while the session is exchanged.
- The hall is behind it, and it shows a small 22 px ring (static under reduced motion), the title “Signing you in” and “Finishing with Google, then back to Progress. Your progress on this device is safe.”
- **Cancelled or failed:** back to Connect with a status line: “Google sign-in was cancelled. Nothing changed; your progress is still on this device.” Focus goes to the Google button.

### 4.6 Connected and Restored

- **Connected** (account had no progress): Progress Overview, with the status line “Connected as {email}. Your progress is now saved across devices.”
  - The status shows “Syncing…” only if the upload takes longer than 1 s, then “Saved across devices” once the server acknowledges.
- **Restored** (second device; this device had nothing meaningful): the status line “Progress restored from your account: Yellow belt, 23 matches, 8 achievements.”
  - There's no ceremony. The Home footer and belt marker update.

### 4.7 Bring your progress together (reconciliation) — 820 px column

This screen is shown only when both sides are meaningful **and** at least one genuine conflict exists (§6.4). If there is nothing to ask, merge silently and show the status line “Progress combined: …”.

- Back is “← Cancel”. Title: “Bring your progress together”.
- Body: “This device and your account both have progress. Most of it combines on its own; {one thing / two things} need{s} your choice.”
- **Combined automatically**, a two-column ✓ list:
  - every completed training activity;
  - every achievement earned;
  - best accuracy, times and combos (the best of each);
  - belt (the higher one earned);
  - matches played since this update (each counted once);
  - Dojang Open history from both.
- **Question A — “Your earlier match totals”.** Shown only when both sides carry legacy counters (§6.3).
  - Explainer: “Totals from before accounts existed can’t be matched up game by game. This device: 9 played, 6 won. Your account: 23 played, 15 won.”
  - `OptionRow` choices:
    - **“Keep the larger of each (recommended)”**, with “23 played · 15 won. Safe if one device copied the other.” (default)
    - **“Add them together”**, with “32 played · 21 won. Only if you played separately on both.”
- **Question B — “Both have a Dojang Open in progress. Keep one:”**, with rows such as “The Open in your account” / “No. 5 · Final next, v Sofia Reyes · Red belt”.
  - The default is the one further along; a tie defaults to the account's Open.
  - Caption: “The other Open is kept in history as abandoned at its best round. This device’s progress stays backed up until the combined version is saved.”
- **Primary:** “Combine progress”.
- **Quiet:** “Stay a guest”. This signs out and leaves the local profile untouched. The account is untouched too.
- **Phones:** one column, with the list shortened to three ✓ lines.

### 4.8 Invitation (once each)

- **Where:** inline, under the promotion note in `ResultOverlay` / `TrainingSummary` for the first promotion (to Yellow), or on the Champion screen for the first title. It never shows anywhere else, and never during play.
- **Layout:** a 1 px line above it. A 15/600 title, “Keep your progress across devices”, then one muted line. Then two quiet actions, **“Save my progress”** and **“Not now”**.
- **It never obscures the achievement.** The screen's own primary (Rematch, Next, Enter a new Open) stays the primary.
- **Rules:**
  - Shown only to guests.
  - “Not now”, or leaving the screen without choosing, sets `dismissed.promotion` / `dismissed.championship` permanently (`dojang.invite.v1`).
  - It is never shown again for that trigger.
  - A player who connects never sees it.
- **“Save my progress”** opens Connect. After sign-in, the player returns to Progress, with the result already recorded locally.

### 4.9 Account

- **Reached from:** Progress › Overview › Account, and from Settings › About (“Account”, a `SettingLink`).
- Back is “← Progress”. Title: “Account”.
- Body (muted): “Your belt, records, achievements and Open history follow you to any device where you sign in. Settings and your fighter choice stay with each device.”
- **Rows** (180 px label column):
  - Signed in as {email};
  - Sign-in method (Google / Email code);
  - Save status (`SaveStatus` + time);
  - This device ({browser} on {OS} · connected {date}).
- **Quiet actions:**
  - **Sign out** (inline confirm, §4.10);
  - **Switch account** (sign out, then Connect);
  - **Download my progress** (JSON of this owner's profile; optional).
- **Footer:** quiet “Delete account and cloud data”, with “Your progress on this device stays. You can keep playing as a guest.”
  - Deletion uses an inline `alertdialog` in the same pattern, then an Edge Function. It is recommended before public launch.

### 4.10 Sign out (inline `alertdialog`, focus on “Stay signed in”)

- **Question:** “**Sign out of {email}?** You’ll play as a new guest on this device. Your progress stays in your account and comes back when you sign in.”
- **If changes are pending** (warn): “{n} changes haven’t synced yet. They stay on this device and sync next time you sign in here.”
- **Checkbox:** “Also remove my progress from this device (shared computer)”. It is unchecked by default. When checked, pending changes are pushed first if online. If they can't be, the checkbox is disabled with “Connect to the internet first so nothing is lost.”
- **Actions:** “Sign out”, and “Stay signed in” (focused). Esc or B cancels.

---

## 5. Statistics, achievements and technique mastery

### 5.1 Statistics

The section uses two columns of rows: label on the left, value on the right (600, tabular).

**Historical: these exist in saves today and show immediately.**

| Group | Stat | Source |
|---|---|---|
| Sparring | Matches played; matches won; win rate (won ÷ played, shown when played ≥ 1, else “—”) | `matches.played/won` |
| Sparring | Wins v White / Red / Black belt | `matches.wins.easy/normal/hard` |
| Sparring | Wins against friends | `matches.friendWins` |
| Training | Activities completed (of 9) | `completed` |
| Training | Completions, all activities | Σ `records[*].completions` |
| Training | Best accuracy (with activity name) | max `records[*].bestAccuracy` |
| Training | Techniques landed in training | Σ `landed` |
| The Dojang Open | Opens entered; championships; best result | `TournamentSave.totals` |

**Counting from this update.** These sit under the label “Counting from this update” in muted text, with a caption: “DOJANG didn’t record these before, so they start at zero today.”

| Stat | Definition (recorded in the `match.finished` event; never affects the simulation) |
|---|---|
| Knockouts | Arcade rounds the player won by the opponent's `ko` event |
| Head kicks landed in matches | `hit` events by the player with zone `head` and a kick technique |
| Counters landed | A player hit landed within **1.4 s** of the player's successful block (the Block → Counter drill's window) |
| Techniques landed in matches | `hit` events by the player, grouped by `AttackKind` (feeds mastery) |

**Rules:**

- Never show a historical-looking number for a metric that wasn't recorded.
- Online and couch matches count for the local player only.
- Forfeits and disconnects are not recorded, as today.

### 5.2 Achievements (17)

Achievements are personal milestones. There are no points, streaks, rankings, rewards or hidden achievements.

They are evaluated by a pure function over the merged progress, so they are always consistent with the data. The first time an achievement becomes true, an `achievement.earned` event is written so it carries a date.

Achievements that existing data proves at migration show **“Earned before this update”**, with no date.

| Group | Achievement | Rule | Retroactive from existing data |
|---|---|---|---|
| Sparring | First victory | won ≥ 1 | Yes |
| Sparring | Ten wins | won ≥ 10 | Yes |
| Sparring | Fifty wins | won ≥ 50 (progress n/50) | Yes |
| Sparring | Beat a Red belt | wins.normal ≥ 1 | Yes |
| Sparring | Beat a Black belt | wins.hard ≥ 1 | Yes |
| Sparring | Friendly rivalry | friendWins ≥ 1 | Yes |
| Sparring | First knockout | knockouts ≥ 1 | No: “Counting from this update” |
| The Dojang Open | First championship | titles ≥ 1 | Yes |
| The Dojang Open | Three-time champion | titles ≥ 3 (n/3) | Yes |
| Training | First challenge | any of body10, head5, alternate, moving completed | Yes |
| Training | Target sweep | all four target challenges (n/4) | Yes |
| Training | Combination mastery | all three combination drills (n/3) | Yes |
| Training | Sharp eye | bestAccuracy ≥ 90% in a target challenge (shows best %) | Yes |
| Training | Block and counter | `block-counter` completed | Yes |
| Techniques | Roundhouse 250 | landed.round (training + matches) ≥ 250 (n/250) | Yes (training part) |
| Belts | Yellow belt | belt ≥ yellow | Yes |
| Belts | Green belt | belt = green | Yes |

**Row anatomy (`AchievementRow`):** a 16 px mark (achieved: fg disc with ✓; in progress: fg ring with a pie fill; not yet: faint ring), name (15/500; muted when not yet), description (13 muted), then on the right either the date or a count with a 160 px 2 px bar. Rows are at least 44 px.

**Overview line:** “8 of 17 earned · personal milestones only: no points, streaks or rankings.”

**Recently earned:** the three most recent dated achievements, on Overview on wider layouts. This is optional.

### 5.3 Technique mastery

- **Rows** list every `AttackKind` in this order: Roundhouse kick, Front kick, Side kick, Punch, Lead-leg roundhouse, Lead-leg front kick, Back kick, Lead-leg side kick. The list is sorted by landed count, highest first.
- **Landed** = training landed (historical) + match landed (from this update).
- **Levels by landed count** (starting thresholds, kept in one config object):
  - Learning (0);
  - Practised (25);
  - Confident (100);
  - Mastered (250).
- **`MasteryRow`:** name (15/500), four 28 × 4 segments (fg up to the current level, fg 16% beyond it), level word, landed (600, tabular, right-aligned), then “N to {next level}” or “Top level”.
- **Intro copy:** “Mastery grows with every clean technique you land. Training counts from your first session; matches count from this update. Levels are personal milestones, not gradings, and don’t change how a technique works.”
- **Footer:** “Levels: Learning · Practised at 25 · Confident at 100 · Mastered at 250 landed. New techniques appear here when DOJANG adds them.”
- **Future techniques** (axe kick, tornado kick and so on) are new `AttackKind`s. They appear automatically. Mastery never unlocks or changes techniques in live combat.

---

## 6. Data and synchronisation (engineering)

**Stack:** Supabase Auth (email OTP and Google OAuth) plus Postgres, unless engineering finds a concrete blocker. Use the official `@supabase/supabase-js` client, loaded **lazily**, only when the player opens Connect or is already signed in, so guest startup cost is unchanged.

### 6.1 Local storage (per owner, so accounts never mix)

| Key | Content |
|---|---|
| `dojang.progress.v1`, `dojang.tournament.v1` | **Unchanged and never deleted.** These are the legacy source, read once by the migration. |
| `dojang.install.v1` | Random install id (uuid), created once per browser profile |
| `dojang.owner.v1` | Current owner: `'guest:<uuid>'` or `'user:<auth uid>'`, plus a masked email for display |
| `dojang.profile.<owner>.v2` | The folded `Progress` + `TournamentSave` view for that owner (what the game reads) |
| `dojang.events.<owner>.v1` | Append-only local event log. Each event is `{ id, kind, payload, at, deviceId, acked }`. |
| `dojang.baseline.<owner>.v1` | The legacy baseline attached to this owner, if any (§6.3) |
| `dojang.backup.<owner>.<ts>` | Snapshot taken before any merge; deleted only after the server acknowledges the combined state |
| `dojang.invite.v1` | `{ dismissed: { promotion: bool, championship: bool } }` |

- **The game keeps calling `recordMatch`, `recordTraining` and so on.** Those functions now also append an event for the current owner. The folded profile is recomputed from baseline + events, either incrementally or by a pure fold.
- **Storage failure** is handled as today (`saveFailed`): the game keeps playing in memory.
- **IndexedDB** is optional if localStorage quotas become a problem. Compact acknowledged events into the profile snapshot after 500 entries; acknowledged events can be dropped locally once folded.

### 6.2 Server schema (Postgres, RLS on everything, `user_id = auth.uid()`)

```sql
create table progress_events (
  id uuid primary key,             -- generated on the device; the dedupe key
  user_id uuid not null references auth.users on delete cascade,
  device_id uuid not null,
  kind text not null,              -- match.finished | training.finished | open.entered | open.bout | open.finished | belt.promoted | achievement.earned | progress.reset
  payload jsonb not null,
  occurred_at timestamptz not null,
  received_at timestamptz not null default now(),
  schema_version int not null default 1
);
create index on progress_events (user_id, received_at);

create table legacy_baselines (
  user_id uuid not null references auth.users on delete cascade,
  install_id uuid not null,
  content_hash text not null,
  payload jsonb not null,          -- migrated Progress + TournamentSave counters at migration time
  policy text not null default 'adopt',   -- adopt | max | add (see 6.3)
  imported_at timestamptz not null default now(),
  primary key (user_id, install_id)
);

create table open_state (          -- the single active Dojang Open per account
  user_id uuid primary key references auth.users on delete cascade,
  active jsonb,                    -- ActiveOpen or null
  version int not null default 0,  -- optimistic concurrency
  updated_at timestamptz not null default now()
);
```

- **Insert events** with `upsert(..., { onConflict: 'id', ignoreDuplicates: true })`. Retries, re-syncs and duplicate uploads are therefore no-ops. **This, not adding totals, is what prevents double counting.**
- **Policies:**
  - `progress_events`: insert and select own rows only. No update or delete, except through the account-deletion function.
  - `legacy_baselines`: insert and select own; update only `policy`.
  - `open_state`: upsert own, with a version check.
- **Pull:** fetch events with `received_at > cursor` (and ids not already seen locally), append them, and re-fold. Pull on sign-in, on app focus, after a push, and every 5 minutes while the menu is open. Never pull or push during a match. Queue, then flush when the match ends.

### 6.3 Legacy save migration (one time, safe)

1. **At first launch of Phase 14,** read `dojang.progress.v1` and `dojang.tournament.v1` through the existing `migrate()` and `loadTournament`.
2. Create the guest owner, and store them as that owner's **legacy baseline** with `install_id` and `content_hash`. The v1 keys are left in place.
3. **When this guest connects for the first time,** upload the baseline to `legacy_baselines` (primary key `(user_id, install_id)`, so it can never be applied twice).
   - The baseline then belongs to that account.
   - A later guest on the same device starts empty and has no baseline, so legacy data can never flow into a second account.
4. **Combining baselines:**
   - **Union-safe facts merge automatically:** completed activities (union), bests (max), the highest belt, achievements (recomputed), and Open history (keyed by `(install_id, number)`).
   - **Counters** (matches played/won, wins by level, friend wins, landed counts, completions, Open totals) **cannot be deduplicated**. When the account already has a baseline from a **different** install, ask Question A (§4.7). The default is **max** per field; **add** only on explicit choice. The choice is stored as `policy` on the new baseline.
   - The same install re-uploading the same hash is a no-op. The same install with a different hash (rare: storage restored) uses max.
5. **Events after migration** always count exactly once, by id.

### 6.4 Connecting: decision table

**“Meaningful”** means any match played, any training record, any Open entered, or a belt above White.

| This device (guest) | Account | Result | Screen |
|---|---|---|---|
| Not meaningful | Empty | Create; upload anything there is | Connected |
| Meaningful | Empty | Upload baseline + events | Connected |
| Not meaningful | Has progress | Download; discard the empty guest | Restored |
| Meaningful | Has progress, no conflict | Auto-merge (events by id, union-safe facts) | Status line “Progress combined” |
| Meaningful | Has progress + both legacy counters and/or both active Opens | Ask only those questions | Bring your progress together |

- **Before any merge,** write `dojang.backup.<owner>.<ts>`. Keep it until the server acknowledges the combined state, then delete it.
- **If anything fails mid-way,** the device stays a guest with its data intact, and the backup is restored automatically on the next launch if needed.
- **Active Open conflict:**
  - The kept Open is written to `open_state` with the version check.
  - The other is finished as abandoned (`finishOpen(s, true)`), so it appears in history with its best round.
  - If the account's Open changed on another device during the merge (version mismatch), re-read and show the question again.
- **An active Open only on one side** is kept, with no question.

### 6.5 Signing out and switching accounts

- **Sign out** switches `dojang.owner.v1` to a **new empty guest**. The account's profile, events and baseline stay under `user:<uid>` keys, for offline continuity and a fast return. They are never read by the guest.
- **“Also remove my progress from this device”** deletes the `user:<uid>` keys after a successful push.
- **Switch account** = sign out, then connect. A different account loads its own cache, or downloads.
- **There are no code paths that read another owner's keys.** That guarantees accounts never mix. Add a unit test for it.
- **Auth expiry:** the supabase-js refresh runs automatically. If refresh fails, the status becomes **Could not sync** with the reason “Sign in again to sync your progress.” and a quiet “Sign in again” (Connect with the email prefilled). Play continues under the same owner. Events stay queued.

### 6.6 Sync engine and status

- Every result is written locally first. Then the push queue flushes at most every 2 s and never during a match.
- **Retry backoff:** 5 s, 30 s, 2 min, then every 10 min, plus immediately on regaining `online` or focus, or on “Retry now”.
- **Status mapping** (exact words in §10):

  | State | When |
  |---|---|
  | `local` | Guest |
  | `syncing` | A push is in flight for more than 1 s (never shown for shorter pushes) |
  | `synced` | Queue empty **and** the last push acknowledged by the server |
  | `waiting` | Offline, or queue non-empty and not failing |
  | `failed` | 4 consecutive failures, a refused write, or an expired session |

- **Never show `synced` optimistically.**

---

## 7. Authentication

### 7.1 Email code (Supabase email OTP)

- **Request:** `supabase.auth.signInWithOtp({ email, options: { shouldCreateUser: true } })`.
  - The email template must contain the **code** (`{{ .Token }}`), not a magic link.
  - **Subject:** “Your DOJANG code: {code}”.
  - **Body:** “Enter this code in DOJANG to save your progress. It works for 10 minutes. If you didn’t ask for it, you can ignore this email.”
- **Verify:** `supabase.auth.verifyOtp({ email, token, type: 'email' })`.
- **Configuration:** OTP length 6, expiry **600 s**, resend after **60 s**. Rely on Supabase's rate limits, and show the rate-limit copy on HTTP 429.
- **Input:** one `<input>` with:
  - `autocomplete="one-time-code"`, `inputmode="numeric"`, `pattern="[0-9]*"`, `maxlength=6`;
  - an `aria-label` of “Verification code, 6 digits”.

  Draw the six cells from its value. Paste strips spaces and dashes, so “482 193” and “482-193” work. Auto-submit at six digits. Backspace moves back.

### 7.2 Error mapping

| Condition | Copy (§10) |
|---|---|
| Invalid email format (client) | “That doesn’t look like an email address. Check it and try again.” |
| Offline (`navigator.onLine === false` or network error) | “You’re offline. Your progress is safe on this device; try again when you’re connected.” |
| 429 on send | “Please wait a minute before asking for another code.” (primary disabled with countdown) |
| Wrong code | “That code didn’t match. Check the latest email and try again.” (cells in warn; input keeps focus and selects all) |
| Expired code | “That code has expired.” + quiet “Send a new code” |
| Too many verify attempts | “Too many tries. Ask for a new code in 5 minutes.” |
| Service unavailable / 5xx | “Sign-in isn’t available right now. Your progress is safe on this device; try again later.” |

### 7.3 Continue with Google

- **Call:** `supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: <origin>/?auth=return, scopes: 'openid email profile' } })`.
  - Use the **full-page redirect**, not a pop-up, so it works on phones and with pop-up blockers. Use the PKCE flow (`flowType: 'pkce'`).
- **Before redirecting,** save `{ owner, returnTo: 'progress', at }` to `sessionStorage['dojang.auth.return']`, and flush local saves.
- **On load with `?auth=return`:**
  1. show “Signing you in”;
  2. let supabase-js exchange the code (`detectSessionInUrl`);
  3. run §6.4;
  4. route to `returnTo`;
  5. clean the URL with `history.replaceState`.
- **Error or `error=access_denied`:** return to Connect with the cancelled status line. Local data is untouched.
- **The button:** use **Google's official “Continue with Google” button asset and branding guidelines** (dark theme on DOJANG's ink), with the official “G” logo. The board shows a neutral placeholder. Don't restyle or recolour the logo. Request no extra scopes.

---

## 8. Offline, failure and unavailable states

- **Connected player offline:**
  - Gameplay continues. Every save goes to this device, and events queue.
  - Home footer and Progress show **Waiting to sync**.
  - Progress adds “You’re offline. Your progress is saved on this device and will sync when you’re back online.” plus “· last synced {time}”.
  - No modal, no toast and nothing in a match.
- **Could not sync:**
  - Progress shows “The save service didn’t respond. Your progress is safe on this device; we’ll keep trying.” plus “· {n} changes waiting” and quiet “Retry now”.
  - Account shows the same status.
  - Home shows the status line only.
- **Cloud unavailable at sign-in:** Connect shows the unavailable copy. The game stays a guest.
- **Storage blocked:** the existing `saveFailed` warning. Connecting is still allowed; data then lives in memory plus the cloud.

---

## 9. Components (additions to `kit.tsx`; existing tokens only)

| Component | Spec |
|---|---|
| `SaveStatus` | 8 px mark plus words, 14 px. Marks: local = muted ring; syncing = ring with an fg arc, rotating 1 turn/s (static under reduced motion); synced = fg dot; waiting = half-filled muted ring; failed = warn dot. `role="status"`, `aria-live="polite"`. Never a pill or badge. Optional suffix (“· just now”) in muted. |
| `AuthField` | Label 13/600 muted above; 52 px input, surface 5% fill, 1.5 px bottom line (fg 24%; brass when focused; warn on error), 17 px text; error text 13 px warn below, wired with `aria-invalid` and `aria-describedby`. Focus ring as standard. |
| `OtpInput` | §7.1. Cells 52 × 60 desktop, 46 × 53 phone portrait, 44 × 50 landscape, 40 × 46 small landscape; 600 weight, tabular; the current cell has a brass bottom line; error = warn lines. |
| `GoogleButton` | Google's official asset, 48 px tall, full column width, radius per Google's guidelines. |
| `MilestoneInvite` | §4.8. Quiet actions only. |
| `AchievementRow` | §5.2. |
| `MasteryRow` | §5.3. |
| `SectionTabs` | `role=tablist`, `aria-controls` panels, roving tabindex, ←/→ select, Home/End, LB/RB on gamepad; scrollable on phones with the selected tab kept in view. |

**Tokens:** unchanged (`src/tokens.css`).

| Token | Use |
|---|---|
| ink `#15120F` | Ground |
| fg `#EFE6D8` | Text, synced dot, achieved marks, bars |
| muted `#A99F90` | Secondary text |
| faint `#7A7166` | Not-yet marks, disabled text |
| surface (fg 7%) | Status line, selected `OptionRow` |
| line (fg 12%) | Dividers |
| warn | Errors, failed sync |
| brass `#C9A062` | Primary button, focus ring, current-item tick, current OTP cell line |

Type follows DESIGN_SYSTEM.md roles: title Hahmlet 44/52 (32/40 on phones), body 16/24, label 13/600, caption 14/20, numeral Plex 600 tabular.

---

## 10. Copy

| Where | Text |
|---|---|
| Status: local | Saved on this device |
| Status: syncing | Syncing… |
| Status: synced | Saved across devices |
| Status: waiting | Waiting to sync |
| Status: failed | Could not sync |
| Guest save block | Connect an account to keep your belt, records and achievements on any device. Nothing changes in the game, and you can keep playing as a guest. · **Save my progress →** |
| Connect title / body | Save your progress / Connect an account to keep your belt, records and achievements on any device. No password, and nothing changes in the game. |
| Connect caption | We use your email only to sign you in. Google shares your name and email with DOJANG; nothing else. |
| Connect footer | Keep playing as a guest |
| Code title / body | Check your email / We sent a 6-digit code to {email}. Enter it here; you can paste it too. |
| Code caption | The code works for 10 minutes. |
| Code actions | Resend code · Use a different email · Verify |
| New code sent | A new code is on its way to {email}. The old one no longer works. |
| Google return | Signing you in / Finishing with Google, then back to Progress. Your progress on this device is safe. |
| Google cancelled | Google sign-in was cancelled. Nothing changed; your progress is still on this device. |
| Connected | Connected as {email}. Your progress is now saved across devices. |
| Restored | Progress restored from your account: {belt}, {n} matches, {n} achievements. |
| Combined (no questions) | Progress combined: {belt}, every achievement and record kept. |
| Reconciliation | See §4.7 |
| Invitation | Keep your progress across devices / Your belts and records are saved on this device. Connect an account to take them anywhere. (Champion: “Your title and records…”) · Save my progress · Not now |
| Offline | You’re offline. Your progress is saved on this device and will sync when you’re back online. |
| Failed | The save service didn’t respond. Your progress is safe on this device; we’ll keep trying. · Retry now |
| Session expired | Sign in again to sync your progress. · Sign in again |
| Account body | Your belt, records, achievements and Open history follow you to any device where you sign in. Settings and your fighter choice stay with each device. |
| Sign out | Sign out of {email}? You’ll play as a new guest on this device. Your progress stays in your account and comes back when you sign in. |
| Sign out, pending | {n} changes haven’t synced yet. They stay on this device and sync next time you sign in here. |
| Sign out, remove | Also remove my progress from this device (shared computer) |
| Delete account | Delete account and cloud data / Your progress on this device stays. You can keep playing as a guest. |
| New stats label | Counting from this update · DOJANG didn’t record these before, so they start at zero today. |
| Retroactive achievement | Earned before this update |

Email addresses are shown in full on the Account screen and code screen only. Elsewhere, mask them: `ama…@gmail.com`.

---

## 11. Responsive layouts

| Viewport | Layout | Boards |
|---|---|---|
| ≥ 1280 (1440 × 900) | 96 px edge; Progress 900 px wide (`.wide`); sign-in 460 px column | All desktop boards |
| 1024–1279 (1024 × 768) | 64 px edge; Progress header stacks; the four numerals in one row; save block beside the next milestone | `P14ProgressTablet` |
| Landscape ≤ 500 px tall (844 × 390) | Icon back + title row with the status at the right; tabs (14 px); four numerals in a row; the save line pinned at the bottom. Code: two columns (text left, cells and Verify right). | `P14ProgressLandscape`, `P14CodeLandscape` |
| Small landscape (740 × 360) | Keyboard-up layout: title row, then cells and Verify on one line, then resend; everything in the top 170 px | `P14CodeSmall` |
| Portrait < 600 px (390 × 844) | Starts at 18vh under the bottom-up scrim; tabs scroll; numerals 2 × 2; full-width primaries (52 px); Connect and Code one column | `P14ProgressPortrait`, `P14ConnectPortrait`, `P14CodePortrait`, `P14MergePortrait` |

Safe-area insets are padded as today. Keep the code entry and Verify above the on-screen keyboard: scroll the active field into view and avoid `100vh` traps.

---

## 12. Input and accessibility

- **Keyboard:**
  - Tab order follows the visual order.
  - Esc = Back (or cancels an inline confirm).
  - Enter = the primary, unless focus is on another control.
  - ←/→ switch Progress sections.
  - On the code input, the digits, paste, Backspace and arrow keys behave natively.
- **Gamepad:** `useGamepadNav` everywhere. A selects, B goes back, LB/RB switch Progress sections.
  - Text entry needs the on-screen or system keyboard, so with a gamepad only, show “Use the keyboard or touch to enter your email.” under the field.
  - Google works with A.
- **Touch:** targets of at least 44 px. Do not autofocus the email field on touch devices. The numeric keyboard comes up for the code.
- **Labels:**
  - Real `<label>`s. `aria-invalid` and `aria-describedby` for errors.
  - Status lines and `SaveStatus` use `role=status`.
  - Inline confirms are `role=alertdialog`, with focus moved in and restored on close.
- **Contrast:** fg and muted on the ink scrims pass 4.5:1. Faint is used only for non-essential marks, always with text.
- **Colour is never the only signal:** every status has words, and achievement states have distinct marks plus text.
- **Reduced motion:** no slides, the syncing arc doesn't rotate, and screens fade only (DESIGN_SYSTEM.md rule 6).

---

## 13. Motion

| Moment | Spec |
|---|---|
| Screen to screen | The existing 240 ms fade plus 8 px slide (fade only with reduced motion) |
| Status line appears | 180 ms fade |
| `SaveStatus` change | 120 ms cross-fade of the mark and words. Syncing shows only after 1 s, to avoid flicker. |
| OTP digit entry | No animation. The error state switches instantly. |
| Inline confirms | Expand in place over 120 ms |
| Achievement earned (in Progress) | None. Achievements are not celebrated mid-game in Phase 14. |

---

## 14. Technical dependencies

- **Supabase project:**
  - Auth: email OTP template with `{{ .Token }}`; Google provider with OAuth client ID and secret.
  - Redirect URLs: the production origin and dev origins.
  - Postgres tables and RLS (§6.2).
  - An Edge Function for account deletion (optional, recommended).
- **Client:**
  - `@supabase/supabase-js` v2, lazy-loaded.
  - Environment variables `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`.
  - No other new runtime dependencies.
- **CSP and PWA:** allow the Supabase origin in `connect-src`. The service worker must not cache auth or REST responses.
- **Privacy:**
  - Store only the email (from auth), progression events and the device id.
  - Show the data use in the Connect caption, and add it to the existing About/credits text.
- **Tests:** unit tests for:
  - the fold (baseline + events → Progress);
  - dedupe (the same event twice);
  - the migration (v1 save → baseline, untouched v1 keys);
  - the decision table;
  - per-owner isolation;
  - the invitation once-only rule;
  - status mapping (never `synced` before an acknowledgement);
  - achievement rules.

---

## 15. Mandatory vs optional

**Mandatory**

- Guest play unchanged. Lazy auth loading.
- The rename to Progress, the five sections, and the Belts section with requirements unchanged.
- `SaveStatus` on Home and Progress, with the five states and server-acknowledged `synced`.
- Email OTP and Google redirect sign-in, with every state in §7.2 and the return handling in §7.3.
- Event log with unique ids and server dedupe; one-time legacy baseline migration; v1 keys preserved.
- The decision table (§6.4), the reconciliation screen with only its genuine questions, and backups until acknowledgement.
- Per-owner storage; sign-out to a fresh guest; switching accounts; session-expiry handling.
- The invitation, once per trigger, permanently dismissible.
- Statistics with historical and new metrics labelled; the 17 achievements; technique mastery.
- Offline queueing, retry backoff, and the failed and unavailable states.
- Every responsive layout listed in §11, plus keyboard, gamepad, touch and reduced-motion support.

**Optional (can follow)**

- “Recently earned” on Overview.
- Download my progress (JSON).
- Account deletion: recommended before public launch.
- A “This device” row with browser and OS.
- IndexedDB storage for long event logs.

---

## 16. Acceptance criteria

1. A first-time player can play every mode without ever seeing a sign-in screen. Nothing blocks or interrupts play.
2. Existing players' progress (v1 saves) appears unchanged after the update, and the v1 keys still exist.
3. Home shows “Progress” instead of “Belt progression”. The Belts section shows the same requirements and states as before.
4. Email: a code arrives, and pasting or typing six digits verifies automatically. Every error in §7.2 shows its copy. Resend is limited to once per 60 s.
5. Google: the full-page redirect returns to Progress. Cancelling returns to Connect with the cancelled line, and local data is unchanged. No pop-up is required.
6. **Connecting with an empty account** uploads local progress. **Connecting a near-empty device to an existing account** restores it. **Both meaningful with no conflict** combines silently, with the status line.
7. The reconciliation screen appears only for two active Opens or two legacy counter baselines, and asks only those questions. “Stay a guest” leaves both sides untouched.
8. Re-sending the same events (retries, two tabs, flaky networks) never changes any total. This is verified by test and against the database's unique key.
9. The same legacy save can never be applied to an account twice or to two accounts.
10. “Saved across devices” never appears before the server acknowledges the latest push. Offline shows “Waiting to sync”, and repeated failures show “Could not sync” with Retry.
11. No status, dialog or toast appears during a match. Sync never runs during a match.
12. Signing out shows a fresh guest. Signing into a different account never shows the first account's data. Signing back in restores the first account, including events queued offline.
13. The invitation appears once after the first promotion and once after the first title, for guests only. It never appears again once dismissed.
14. Statistics show historical values immediately. New metrics read “Counting from this update” and start at zero.
15. Achievements: retroactive ones read “Earned before this update”. Progress counts match the rules in §5.2.
16. Mastery levels follow the thresholds, which live in one config object.
17. Every layout in §11 matches its board. Touch targets are at least 44 px. Keyboard, gamepad and screen-reader paths work. Reduced motion removes movement.
18. Typecheck, lint, the existing test suite, the new tests (§14) and the production build all pass. Guest startup bundle size is unchanged apart from the lazy chunk.

---

## 17. Package contents

```
DOJANG_Phase14_Handoff/
  DOJANG_PHASE_14_DESIGN_HANDOFF.md      this document
  screens/                               every board as PNG at 2×
    00-system/          direction, save status, components, auth states
    01-guest/           home, empty, guest overview, invitations
    02-connect/         connect, code, Google return/cancelled, connected, restored, reconciliation
    03-progress/        belts, statistics, achievements, techniques
    04-sync-account/    waiting, offline, failed, account, sign-out
    05-responsive/      tablet, phone landscape, small landscape, phone portrait
  source/                                every board's .dc.html, including the clickable flows
    P14FlowDesktop.dc.html               home → progress → connect/code or Google → (merge) → connected → account → sign out; invitation path
    P14FlowMobile.dc.html                second device: progress → connect → code → restored (or combine) → account → sign out
```

The clickable flows run on the Design canvas. Their state machine (in the `<script>` block) is a precise reference for screen order and copy.
