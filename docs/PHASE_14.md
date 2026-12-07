# Phase 14: Player Identity, Cloud Progress & Achievements

The branch is `phase-14-identity`, built on `main` at `cb4d950`. The design source is `docs/phase14/`:
- the handoff;
- the boards, as 1× JPEG copies of the 2× PNGs;
- the board sources and clickable flows.

**Play first, save when you're ready.** DOJANG stays fully playable without an account. A player can connect with an email code or Continue with Google, and then their belt, records, achievements and Open history follow them to any device.

Nothing in combat, AI, netcode, scoring, timing or tournament rules changed. Belt requirements are unchanged; a test pins them.

## 1. What was built

### 1.1 Local foundation (every player, guests included)

**Event log.** Every progression result is an **event with a device-generated uuid**:

| Event | Written by |
|---|---|
| `match.finished` | `recordMatchResult` |
| `training.finished` | `finishTraining` |
| `belt.promoted` | the existing promotion check |
| `progress.reset` | Reset |
| `open.entered`, `open.finished` | the Open's save path |
| `achievement.earned` | the first time an achievement becomes true |

**The fold.** The game reads a **pure fold** of the legacy baseline plus the events (`src/game/profile/fold.ts`).
- It reuses the existing reducers (`recordMatch`, `recordTraining`, …), dedupes by id and applies events in (time, id) order.
- The same events always give the same profile, on any device and in any arrival order.

**Storage per owner** (handoff §6.1):

| Key | Content |
|---|---|
| `dojang.install.v1` | Install id |
| `dojang.owner.v1` | `guest:<uuid>` or `user:<auth uid>` |
| `dojang.profile.<owner>.v2` | Folded view and the active Open |
| `dojang.events.<owner>.v1` | Event log |
| `dojang.baseline.<owner>.v1` | Legacy baseline(s) |
| `dojang.sync.<owner>.v1` | Pull cursor, last acknowledgement, `open_state` version |
| `dojang.backup.<owner>.<ts>` | Pre-merge backup |
| `dojang.invite.v1` | Invitation dismissals |
| `dojang.device.v1` | The fighter choice (a device setting, not synced) |

- Every read and write takes the owner and builds that owner's keys.
- There is **no function that lists or reads another owner's data**.

**Legacy migration.**
- At first launch, `dojang.progress.v1` and `dojang.tournament.v1` are read through the existing `migrate()` / `loadTournament` and become this install's **baseline**.
- The baseline lists the achievements that old save already proves, which show as "Earned before this update".
- **The v1 keys are never written or deleted again**; nor are `dojang.settings.v1` and `dojang.nick`.

### 1.2 New match metrics (`src/game/profile/metrics.ts`)

A read-only collector counts these for this device's player and adds them to `match.finished`:
- knockouts (Arcade rounds won by the opponent's knockout);
- head kicks landed;
- counters (a hit within 1.4 s of the player's successful block, one per block);
- techniques landed by `AttackKind`.

Offline it observes each tick. Online it stages each simulated frame and counts **only confirmed frames**, as the replay recorder does. A rollback never miscounts.

### 1.3 Progress screen (was "Belt progression")

Lazy-loaded. Its parts:
- **Header:** an identity row with the save status, a one-off status line, then the section tabs.
- **Tabs:** `role=tablist`, ←/→ and Home/End, LB/RB on a gamepad, scrolling with "Stats" on phones.

| Section | Contents |
|---|---|
| Overview | Matches, Training of 9, Championships, Achievements of 17; the next milestone's requirement rows; the save block (guest, member, offline, failed and expired variants); the empty state |
| Belts | The existing ladder, unchanged. Reset uses the connected wording when signed in. |
| Statistics | Historical values, then "Counting from this update" with its caption |
| Achievements | 17 rules (`achievements.ts`): dates, "Earned before this update", counts with bars, "Counting from this update" |
| Techniques | Mastery sorted by landed, thresholds 0 / 25 / 100 / 250 in one config (`mastery.ts`) |

### 1.4 Save status

`SaveStatus` shows a mark plus words in the Home footer and on Progress. It has five states: local, syncing, synced, waiting and failed. Two rules:
- **Syncing** shows only after a push has run for more than 1 s.
- **Synced** shows only after the server acknowledges a push that left the queue empty.

The mapping is a pure function (`status.ts`) with tests. The syncing arc stops under reduced motion.

### 1.5 Sign-in

Lazy. Supabase loads only when a player opens Connect or already has a session.

- **Email code.**
  - Connect ("Save your progress") and Code ("Check your email") cover every state in §7.2.
  - `OtpInput` is one real input with `autocomplete="one-time-code"` and `inputmode="numeric"`. It draws six cells, strips spaces and dashes from a paste, and auto-submits at six digits. Backspace and arrow keys work natively.
  - Resend is available after 60 s.
  - Gamepad-only players see "Use the keyboard or touch to enter your email."
- **Continue with Google.**
  - Full-page redirect with PKCE. The return target goes to `sessionStorage['dojang.auth.return']` before leaving.
  - "Signing you in" shows on `?auth=return`, then the URL is cleaned with `history.replaceState`.
  - Cancelled or error: back to Connect with the cancelled line, with focus on the Google button.

### 1.6 Connecting

`connect.ts` implements the decision table (§6.4). It is pure and each row has a test.

| This device | Account | Result |
|---|---|---|
| Nothing meaningful | Empty | Create (Connected) |
| Progress | Empty | Upload (Connected) |
| Nothing meaningful | Has progress | Download (Restored) |
| Progress | Progress, no conflict | Silent combine (status line) |
| Progress | Progress, with a conflict | **Bring your progress together**, asking only what applies |

The two possible questions:
- **Earlier match totals**, when two installs both carry legacy counters. "Keep the larger of each" is the default; "Add them together" applies only on explicit choice, and the choice is stored as the baseline's `policy`.
- **Two active Opens.** The kept one is written to `open_state` with a version check and re-asked on conflict. The other is finished as abandoned, using the existing walkover and the seeded fallback for the remaining fixtures.

**Order of writes.** Everything is written to the account and acknowledged *before* this device switches owner, with a backup kept for the duration.
- A failure leaves the device a guest with its data.
- "Stay a guest" writes nothing on either side.

### 1.7 Sync engine (`sync.ts`)

- **Pushing:** local first; push at most every 2 s; never during a match (queued, then flushed when the match screen closes).
- **Pulling:** on start, focus, regaining the connection, after a push, and every 5 minutes in menus.
- **Retries:** backoff of 5 s, 30 s, 2 min, then every 10 min; immediately on online, focus or "Retry now".
- **Offline:** shows Waiting to sync.
- **Failures:** four failures or a refused write show Could not sync.
- **Expired session:** Could not sync with "Sign in again"; events stay queued under the same owner.

### 1.8 Account and invitation

**Account** (also linked from Settings › About):
- rows for email, method, save status and this device;
- an inline sign-out `alertdialog`, with focus on "Stay signed in", a pending-changes warning, and "Also remove my progress from this device", allowed only after a successful push;
- Switch account;
- Download my progress (JSON).

A connected Reset is a `progress.reset` event, so other devices reset too.

**Milestone invitation:**
- **Where:** under the promotion note in result panels and the training summary for the first promotion, and on the Champion screen for the first title.
- **Who:** guests only.
- **Once:** any choice, or leaving the screen, sets `dojang.invite.v1` for that trigger permanently.

## 2. Supabase setup (to do before release)

Nothing has been applied to a live project.

1. **Create a Supabase project.** Note the Project URL and the `anon` public key (Settings › API).
2. **Apply the migration** `supabase/migrations/20261206000000_phase14_progress.sql`.

   With the CLI, link the project first:

   ```bash
   supabase link --project-ref <ref>
   ```

   Then push the migration:

   ```bash
   supabase db push
   ```

   Alternatively, paste the file into the SQL editor. It creates `progress_events`, `legacy_baselines` and `open_state` with RLS on all three, per §6.2:
   - **`progress_events`:** append-only; insert and select own rows; the server sets `received_at`.
   - **`legacy_baselines`:** primary key `(user_id, install_id)`; only `policy` can be updated.
   - **`open_state`:** the version must advance by exactly one.
   - **Signed-out visitors:** nothing is granted to `anon`.
3. **Email code** (Authentication › Providers › Email):
   1. Enable the Email provider.
   2. Set the OTP expiry to **600** seconds and the OTP length to **6** (Authentication › Settings, or Providers › Email, depending on the dashboard version).
   3. Under Authentication › Email Templates, edit **both "Magic Link" and "Confirm signup"**. Supabase sends the first to returning users and the second to new ones.
      - Subject: `Your DOJANG code: {{ .Token }}`
      - Body: `Enter this code in DOJANG to save your progress. It works for 10 minutes. If you didn't ask for it, you can ignore this email.` followed by `{{ .Token }}`.
      - The templates must contain **`{{ .Token }}`**, not a magic link.
   4. Keep Supabase's rate limits. The app shows the rate-limit copy on HTTP 429 and enforces the 60 s resend itself.
   5. Use a custom SMTP sender before launch. Supabase's built-in sender is rate-limited heavily.
4. **Google:**
   1. In Google Cloud Console › APIs & Services › Credentials, create an **OAuth client ID (Web application)**.
   2. Add the authorised redirect URI `https://<ref>.supabase.co/auth/v1/callback`.
   3. Configure the OAuth consent screen with scopes `openid`, `email` and `profile`, and the app name "DOJANG".
   4. In Supabase › Authentication › Providers › Google, enable it and paste the client ID and secret.
5. **URL configuration** (Authentication › URL Configuration):
   - Site URL: `https://dojang.balogunoluwasogo.com`
   - Redirect URLs:
     - `https://dojang.balogunoluwasogo.com/**`
     - `http://localhost:5173/**`
     - `http://localhost:4173/**`
     - your Vercel preview pattern, for example `https://*-<team>.vercel.app/**`
6. **Environment variables** (Vercel › dojang › Settings › Environment Variables, for Production and Preview):
   - `VITE_SUPABASE_URL`: the Project URL;
   - `VITE_SUPABASE_ANON_KEY`: the anon public key. It is designed to be public; RLS protects the data.

   Then redeploy, because Vite bakes these in at build time. For itch.io, pass the same two variables to `npm run build:itch`.
7. **Account deletion** (optional, recommended before public launch): not built (see §5).
8. **CSP and PWA:** the site has no Content-Security-Policy and no service worker, so nothing to change. If a CSP is added later, allow `https://<ref>.supabase.co` in `connect-src`.

**Without these variables** the game behaves as a guest-only build: Progress works, and Connect shows "Sign-in isn't available right now. Your progress is safe on this device; try again later."

## 3. Verification

| Check | Result |
|---|---|
| `tsc -b` | Pass |
| Lint | **No lint script or linter is configured in this repository**, so nothing was run. |
| `npm test` (Vitest) | **226 passed**: 182 existing, unchanged, and 44 new |
| `npm run build` | Pass |
| `npm run e2e` (guest, production build) | 71/71 |
| Existing dev checks | `open-check` 48/48, `modes-check` 7/7, `select-check` 19/19 |
| `scripts/dev/identity-check.mjs` | 21/21 (see below) |
| `scripts/dev/identity-layout.mjs` | 61/61: every Phase 14 screen at 1440×900, 1024×768, 844×390, 740×360 and 390×844; no sideways scroll; touch targets ≥ 44 px; email autofocus off on touch; code cells and Verify on screen |
| `scripts/dev/invite-check.mjs` | 7/7: a real match earns Yellow; the invitation shows once under the promotion note with Rematch still primary; "Not now" is permanent; the `match.finished` event carries the new metrics (2 knockouts, 4 head kicks) |

The new unit tests are in `tests/profile.test.ts`, `metrics.test.ts`, `cloud.test.ts` and `invite.test.ts`. They use a mock cloud with the migration's guarantees, and the suite makes no network calls. They cover:
- the fold;
- dedupe, including the same event id applied twice;
- the legacy migration: v1 keys byte-for-byte unchanged, and a baseline never applied twice or to a second account;
- all five decision-table rows;
- per-owner isolation, including signing into B never exposing A, and returning to A with its offline queue;
- the invitation once-only rule;
- the status mapping, never synced without an acknowledgement;
- all 17 achievement rules;
- mastery thresholds;
- belt requirements unchanged;
- a connected reset propagating;
- "Stay a guest" changing nothing.

`identity-check.mjs` runs the **real supabase-js client** against a fake Supabase API served by Playwright (`scripts/dev/fakeSupabase.mjs`), with no network and no project. It checks:
- guest startup loads no cloud code;
- the Connect and Code states, including a wrong code, then a pasted "482 193" that auto-verifies;
- "Connected as …" and "Saved across devices" appear only after the server holds the baseline;
- a reload re-sends nothing;
- the Account screen and sign-out `alertdialog` (focus, Esc), leading to a fresh guest;
- a second install reconciling earlier totals, with "keep the larger" as the default.

### Guest startup bundle (JS and CSS loaded to reach the menu, measured in a browser)

Measured with `scripts/dev/startup-size.mjs`, on a build with the Supabase variables set, as production will be:

| Build | Files | Raw | Gzip |
|---|---|---|---|
| `main` (`cb4d950`) | 13 | 1,654.7 KB | 464.1 KB |
| This branch | 15 | 1,677.9 KB | 472.0 KB |
| Difference | +2 | **+23.2 KB (+1.4%)** | **+7.9 KB (+1.7%)** |

- **Lazy chunks, only for players who open Progress or Connect, or are signed in:**

  | Chunk | Raw | Gzip |
  |---|---|---|
  | Progress screen | 15.2 KB JS + 7.4 KB CSS | 5.1 KB + 2.0 KB |
  | Sign-in and Account screens | 16.5 KB JS + 6.7 KB CSS | 6.0 KB + 2.0 KB |
  | Sign-in controller | 9.5 KB | 3.8 KB |
  | Sync engine | 4.5 KB | 1.7 KB |
  | `cloud` (supabase-js and its dependencies) | 218 KB | 56 KB |

- **What the remaining growth is:** the event-log foundation the game needs before its first frame. That is the fold, the per-owner storage, the profile, the 17 achievement rules (to date an achievement when it first becomes true), the match-metrics collector, the save status and the account store. See §4.

## 4. Decisions and deviations

| Topic | Decision |
|---|---|
| Startup bundle | The handoff asks for an unchanged guest startup "apart from the lazy chunk". Every Phase 14 screen and the whole cloud stack are lazy. The local event log can't be: the game reads progress through it at boot. That leaves +7.9 KB gzip (§3). |
| v1 keys | Read once at first launch (the baseline), then never written. An older build opened on the same browser would show the pre-Phase-14 save. |
| Fighter choice | Moved to `dojang.device.v1`. The handoff says the fighter stays with each device, and it is not a progression event. |
| Reset scope | As before Phase 14: belt, records, match history and the new statistics reset; the Open's history and titles are kept. |
| `open.bout` | Accepted by the schema and the fold (ignored) but not emitted. The active Open travels through `open_state`; bouts reach the totals through `match.finished` and `open.finished`. |
| Same install, different hash | The server key `(user_id, install_id)` admits one baseline, so a re-upload from a restored install is ignored. The handoff says "max", but the original stays; no double counting either way. |
| Wrong vs expired code | Supabase returns the same error for both. The app treats a code older than 10 minutes as expired and anything else as wrong. |
| Google inside a frame | Hidden when the game is embedded (itch.io): Google refuses to sign in inside iframes, and the redirect can't return to the itch page. Email codes work there. |
| Google button | The official multi-colour "G" mark and Google's dark-theme colours (#131314 fill, #8E918F stroke, #E3E3E3 text). Google specifies Roboto Medium; the game doesn't download fonts, so it falls back to the bundled IBM Plex Sans. Check against Google's branding guidelines before launch, or swap in Google's downloadable button asset. |
| Kit components | `AuthField`, `OtpInput` and `GoogleButton` live in the lazy sign-in module rather than `kit.tsx`, so guests don't download them. `SaveStatus` and `MilestoneInvite` are small startup components. |
| Settings › About | "Account" opens Account for members and Connect for guests. The privacy text says what an account stores. |
| Overview numerals | Four, per the handoff (one board shows three). |
| Invitation placement | Inside the promotion note's block, after a hairline, so it appears wherever that note does: Arcade/Competitive, online and Open result panels, and the training summary. The Champion screen shows the championship invitation, and shows it instead of the promotion one when both trigger at once. |
| Server guards | `received_at` is set by a trigger (clients can't move the pull cursor), and the `open_state` version must advance by exactly one. |
| Commits | Steps 6–9 landed in one commit because they share the sign-in controller. The Account screen's sign-out shipped in that commit too. |

## 5. Known limitations and follow-ups

- **Optional items skipped:**
  - "Recently earned" on Overview.
  - **Account deletion** (the Edge Function and its `alertdialog`), recommended before public launch.
  - IndexedDB for long event logs.

  "Download my progress" and the "This device" row were built.
- **No event compaction.** Acknowledged events stay in localStorage. A match event is about 300 bytes, so thousands of matches fit, but compaction after 500 entries (handoff §6.1) is a follow-up.
- **Open conflicts after connecting** are resolved by the account's version: a device that loses the race adopts the account's Open. The reconciliation question is asked only at connect time, as the handoff specifies.
- **Not tested against a real Supabase project or real Google OAuth.** The end-to-end checks use the real client against a faithful fake. Verify these on a staging project:
  - email delivery and the templates;
  - the Google consent screen and redirect;
  - RLS with two real users.
- **Older builds.** An older build opened on the same browser after this update reads the frozen v1 save and writes to it. Those changes would not reach the Phase 14 profile.
- **Dev checks.** `replay-check.mjs` still compares the frozen v1 Open key before and after watching a replay. The check remains valid but is weaker.
- **Real devices.** All layouts were checked in Chromium at the five board sizes; nothing ran on real iOS or Android devices or in Safari.
