# DOJANG Phase 15 — Advanced Training: Design Handoff

**Status:** Round 2 complete, approved direction. Design only: no production code was changed.
**Date:** 8 December 2026
**Repository:** https://github.com/balogunsogo/dojang (`main` at the Phase 14 merge, 2f1c71b)

**Companion docs:**

- *DOJANG Phase 15 — Advanced Training: Technical Discovery* (Claude Doc). It covers engine rules, scoring formulas, the data model, tests and implementation phases.
- *DOJANG_PHASE_15_DESIGN_BRIEF.md*, the brief this design pass answers.

**Design canvas:** https://claude.ai/artifact/KyHo68C5GZbQZJD2NoFjF2, page **Phase 15 · Advanced training** (`#page-p15`).

This document is the design contract. The technical discovery doc stays the engine contract. Where the two overlap, the technical doc owns timings, scoring and data; this one owns layout, copy, cues and states.

---

## 1. Approved decisions

| Topic | Decision |
|---|---|
| Visual cues | A coral ring at **Steady only**. **Sharp** and **Fight Pace** use the partner's body movement alone. Reduced motion is respected. Feints are indistinguishable from real attacks. |
| Opening marker | The yellow ring gets more contrast for **advanced training only**: brighter, steady and not oversized. The nine core activities keep today's ring. |
| Mobile | Tier selection lives **inside the expanded drill row** on phones and tablets. Touch targets are comfortable and the layout stays clear on small phones. |
| Drill names | **Read and defend**, **Find the opening**, **Counter the recovery**. |
| Tier names | **Steady**, **Sharp**, **Fight Pace**, the same in every drill. |
| Live feedback | Short instructions and one coach tip at a time. Concise outcome words, for example **Read**, **Late**, **Guard held**, **Bit the feint**. |
| Results | The existing summary layout: score, pass count, reaction time (or the drill's timing) and a next-tier primary button. |
| Progress | The core **x / 9** is untouched. Advanced training shows **drills x of 3** and **tiers x of 9** on its own. |
| Scope | No belt requirement, no new achievements and no locks. Guests play everything. No new screens, pop-ups, components or design-system additions. |

---

## 2. Board index (canvas page p15)

### Approved direction

| Board | What it shows |
|---|---|
| `P15Direction` (A) | Three drills, outcomes, pass marks, tiers and rules |
| `P15Cues` (B) | Round 1 cue options in all four arenas, with the approved choice and the opening-ring before/after |

### Desktop, 1440×900

| Board | What it shows |
|---|---|
| `P15SelectDesktop` (C1) | The Training screen with the Advanced group and the tier control in the detail column |
| `P15HudReact` (D1) | Read and defend at Steady: the coral tell ring, the **Read** toast and toast copy |
| `P15HudOpening` (D2) | Find the opening at Sharp: the improved yellow ring, **Early** and a coach tip |
| `P15HudCounter` (D3) | Counter the recovery at Fight Pace: body tell only, the kick chamber and the buffering tip |
| `P15Results` (E) | Results, passed, with notes |

### Responsive screens

| Board | What it shows |
|---|---|
| `P15SelectTablet` (C3) | 1024×768: expanded row with the tier control |
| `P15SelectLandscape` (C4) | 844×390: compact header and two columns (list and tier) |
| `P15SelectSmall` (C5) | 740×360: the same as C4 |
| `P15SelectPortrait` (C2) | 390×844: expanded row |
| `P15SelectSmallPhone` (C6) | 375×667: expanded row on a small phone |
| `P15HudLandscape` (D4) | 844×390 with touch controls |
| `P15HudSmall` (D5) | 740×360 with touch controls |
| `P15HudPortrait` (D6) | 390×844 with touch controls |
| `P15ResultsTablet` (E2) | Results at 1024×768 |
| `P15ResultsLandscape` (E3) | Results at 844×390 |
| `P15ResultsPortrait` (E4) | Results at 390×844 |

### States and specification

| Board | What it shows |
|---|---|
| `P15SelectStates` (S1) | Row and tier states, input mapping and touch rules |
| `P15CueSpec` (S2) | Ring properties, the Steady timeline, the tier matrix and sound |
| `P15FeedbackStates` (S3) | All outcome toasts, hint lines and coach tips |
| `P15ResultsStates` (S4) | Not yet, Fight Pace passed and Counter passed; the primary-action rules |
| `P15Progress` (S5) | The Progress Overview with the Advanced numeral and the tier list |

### Clickable flows (interactive; press Play on the canvas)

| Board | What it shows |
|---|---|
| `P15FlowDesktop` (F1) | 1440×900. Pick a drill and tier, run attempts (tell, then respond in time or late), see results, then go to the next tier. Prototype controls toggle sound and reduced motion. |
| `P15FlowMobile` (F2) | 390×844. The same journey with the expanded-row tier control. |

Static captures of each flow state are in `flows/`, and every board is in `screens/`. Phone boards are captured at 2×.

All 3D scenes are **real renders from the current game** in each arena. For the cue images, the partner's existing target ring was recoloured and resized at runtime. Nothing in the repository was changed.

---

## 3. The drills (design summary)

| | Read and defend | Find the opening | Counter the recovery |
|---|---|---|---|
| Family | Reaction | Timing and precision | Counterattack |
| Player does | Watches the tell, then blocks or steps out so the attack misses | Waits while the partner guards; when it opens and lights a zone, lands a clean kick there before the guard returns | Defends the attack, then lands a valid hit before the partner covers |
| Good | **Read** | **Sharp** (first half of the window) · **Clean** | **Counter** |
| Miss | **Late** · **Guard held** · **Bit the feint** (Fight Pace) | **Early** · **Wrong target** · **No point** · **Missed** | **Late** · **Jumped in** · **Not defended** · **No point** |
| Pass (Steady · Sharp · Fight Pace) | 8 of 10 · 8 of 10 · 9 of 12 | 6 of 8 · 6 of 8 · 8 of 10 | 6 of 8 · 6 of 8 · 8 of 10 |
| Progress word on the HUD | Read *n* / N | Opening *n* / N | Counter *n* / N |
| Timing fact in results | Median reaction (ms) | Sharp count (no ms) | Median counter gap (ms) |

**Rules shared by all three drills:**

- Every tier is open to everyone, guests included.
- The recommended tier is the highest tier passed plus one.
- Passing Steady completes the drill.

---

## 4. Training selection

### 4.1 Layout by size

| Viewport | Where the tier control lives | Notes |
|---|---|---|
| ≥ 1180 × 600 (desktop) | **Detail column**, under Objective | Today's layout. The detail column gains Tier (Segmented), a recommended line, facts (Goal · Tell or Window · Best) and the guard rule, above the existing Arena picker. |
| < 1180 wide, or portrait (tablet, phones) | **Inside the expanded drill row** | Only the selected advanced row expands, showing the Segmented control plus one line. Selecting a core activity collapses it. |
| Landscape, height ≤ 500 (844×390, 740×360) | **Right column** beside the list | Compact header (← 44 px button and a 28 px Hahmlet title, with the advanced counts on the right), list on the left, tier control and Begin on the right. See §12, finding 1. |

### 4.2 Group header

- "Advanced training" is the group label, 13/600 muted, after "Combination drills".
- Its counts, **"x of 3 drills · y of 9 tiers"**, sit on the right on desktop and tablet, and on a second line on phones. They use tabular figures and are muted.
- The core groups and the core count are unchanged.

### 4.3 Drill rows

| Drill | Description line | Progress suffix |
|---|---|---|
| Read and defend | Block or step out after the tell | · Steady passed / · Steady and Sharp passed / · All tiers passed / *(nothing)* |
| Find the opening | A clean kick before the guard returns | same |
| Counter the recovery | Defend, then hit back before they cover | same |

- In landscape the row shows only the progress (for example "Steady passed" or "Not started") because width is short.
- There are no icons, badges, chips or lock marks.

### 4.4 Tier control

- The existing **Segmented** component: Steady · Sharp · Fight Pace.
- Height is 40 px on desktop and **44 px** on touch. On phones it uses three equal segments.
- The recommended tier is pre-selected on first open. After that, the last tier chosen per drill is remembered on this device.
- The recommended line uses muted text only and **never brass**:
  - "Recommended — start here."
  - "Recommended next — you passed Steady."
  - "Open to you. Recommended: Sharp."
  - "Passed. Play again any time."
  - "All tiers passed. Best 92 at Fight Pace."
- Facts on desktop:

  | Fact | Value |
  |---|---|
  | Goal | Read / Land / Counter *n* of N |
  | Tell (or **Window** for Find the opening) | ≈ 0.9 / 0.57 / 0.4 s to contact; openings 1.0 / 0.7 / 0.5 s open |
  | Best | Score, or "—" with "Not yet passed" |

- Guard rule copy (desktop detail column and first run): "Guard must be down when the tell starts — holding it the whole time doesn't count. Sound is optional: every tell is visible."
- The primary button is a single button reading **"Begin Steady" / "Begin Sharp" / "Begin Fight Pace"**, with the Enter hint.

### 4.5 States and input (S1)

- **Rows:**
  - rest;
  - hover: background fg 4%;
  - focus: 2 px brass outline inset;
  - selected: fg 7% with the filled radio.
- **Segmented:** selected (fg 7% with a 2 px fg underline), rest (muted), focus (brass ring).
- **Input:**

  | Action | Keyboard | Gamepad |
  |---|---|---|
  | Move between drills | ↑ / ↓ | D-pad |
  | Change tier | ← / → | D-pad ← / → |
  | Move from list to tier | Tab | — |
  | Begin | Enter | A |
  | Back | Esc | B |

  On touch, tap the row, then tap a tier.

### 4.6 Touch targets

| Element | Size |
|---|---|
| Rows | at least 64 px on phones (70 on desktop), full-width hit area |
| Segmented | 44 px tall; each segment at least 90 px wide down to a 320 px screen. "Fight Pace" fits at 15 px. |
| Begin | 56 px (48 in landscape), always visible; the list scrolls behind a 24 px fade |
| Back (compact landscape) | 44 × 44 |

---

## 5. Visual cues (S2, B)

### 5.1 Matrix

| Tier | Body tell | Coral ring | Sound | Feints |
|---|---|---|---|---|
| Steady | Guard drops, half step in | **Yes, closing** | tock + footstep | No |
| Sharp | Guard drops, half step in | No | tock + footstep | No |
| Fight Pace | Guard drops, half step in | No | tock + footstep | 25%, identical for the first 12 ticks |

### 5.2 Ring properties

All three columns use the existing `Effects.setTarget` ring mesh: same geometry, one draw call, no new mesh, texture, shader, outline or glow.

| Property | Tell ring (Steady) | Opening ring (advanced) | Today's target ring (unchanged) |
|---|---|---|---|
| Colour | `#E07A5F` (`--warn`) | `#FFE27A` | `#F4D35E` |
| Opacity | 0.95, steady | 1.0, steady (no pulse) | 0.6–0.9 pulse |
| Scale | **1.9× → 1.0×**, linear over the cue lead | Body **1.25×** (unchanged) · head **0.95×** (was 0.8) | Body 1.25× · head 0.8× |
| Position | Trunk protector | The lit zone | The lit zone |
| Ends | Fades over 120 ms at contact | Fades over 120 ms when the guard returns | — |
| Reduced motion / Reduce flashes | **Static 1.35×**, opacity fade at contact | Same (it never pulses) | Unchanged |

**Implementation notes:**

- Give `setTarget` optional parameters: colour, scale multiplier and a pulse on/off flag, defaulting to today's values.
- Advanced drills pass their values. The core activities keep calling it exactly as now.
- The colour is a material colour swap, so it needs no new material instance.

### 5.3 Contrast evidence

- In `assets/cue-renders/`, the files `p15-c-<arena>-openBody.jpg` show today's ring.
- The files `p15-o-<arena>.jpg` show the advanced ring.
- The pulse trough is what loses the ring on the Courtyard and Gym floors. A steady 1.0 opacity fixes it without enlarging the ring.

### 5.4 Sound and announcements

- **The tell's sound:**
  - the existing `tock` (gain 0.2) plus the partner's `mat` footstep, on the **SFX channel**;
  - silent when muted, and it follows the SFX volume;
  - a feint plays the same sound at the same moment.
- **Screen readers:** the polite live region says **"Tell"** at the tell and the **outcome word** after it. Nothing is announced during a technique.
- **With sound off and colour ignored:** the body tell (and, at Steady, the ring's size change) carries the full information.

---

## 6. Live feedback

### 6.1 HUD bar

This is the existing training bar. Positions and touch controls are unchanged.

- The kind label reads **"Advanced"**.
- The name reads **"[Drill] · [Tier]"**.
- The progress shows the good outcome only, for example **"Read 6 / 10"**.
- **Hint** stays as it is.
- There is no clock, no accuracy and **no live milliseconds**.
- **Sizes:**

  | Viewport | Bar |
  |---|---|
  | Desktop | max 760 px wide, 38 px tall |
  | Phones | 34 px tall; the name truncates with an ellipsis |

- **Portrait:** the bar must clear the pause and settings buttons: `left: 52px; width: calc(100% - 104px)` (see D6).

### 6.2 Hint line under the bar

One short line plus the scheme-aware "how" from `Coach.how()`.

| Drill | Line | Keyboard | Gamepad | Compact touch |
|---|---|---|---|---|
| Read and defend | Watch for the tell | hold Space to block, or step back | hold LB | hold Guard |
| Find the opening | Target: **Body** / **Head** (the zone word in `#FFE27A`) | kick without holding E / hold E | hold RT for head | set the chip to Body / Head |
| Counter the recovery | Defend, then counter | lead kicks are fastest | lead kicks are fastest | lead kicks are fastest |

### 6.3 Outcome toasts

- One toast per attempt, shown for 0.9 s, using the existing pop animation (a fade only under reduced motion).
- **Good outcomes:** fg at 40 px on desktop, 28 px on phones.
- **Misses:** muted at 30 px on desktop, 22 px on phones.
- **Position:**

  | Layout | Toast position |
  |---|---|
  | Desktop | 20% from the top |
  | Landscape phones | 70 px from the top, clear of the hint line and the partner |

| Drill | Word | Sub-line |
|---|---|---|
| Read and defend | Read | Guard up after the tell |
| | Late | Raise it as the tell starts |
| | Guard held | Let it drop between attacks |
| | Bit the feint | Reset after a fake |
| Find the opening | Sharp | First half of the window |
| | Clean | Landed in time |
| | Early | The guard was still up |
| | Wrong target | Aim for the head / body |
| | No point | *(engine reason, as today)* |
| | Missed | The guard came back |
| Counter the recovery | Counter | Before they covered |
| | Late | They covered in time |
| | Jumped in | Let them attack first |
| | Not defended | Block or step out first |
| | No point | *(engine reason)* |

### 6.4 Coach tips

- One tip on screen at a time. The existing priority, cooldown and repeat rules apply, and tips never appear mid-technique.
- The wording below is the keyboard version; every scheme goes through `Coach.how()`.

| Code | Offered after | Tip |
|---|---|---|
| held | 2 × Guard held | You had guard up before the tell. Drop it, watch the hip, then block. |
| late | 2 × Late | Raise your guard as the guard drops — don't wait for the kick. |
| feint | 1 × Bit the feint | That was a fake. Let your guard down again before the next tell. |
| read | 3 Reads in a row | Good reads. Keep your guard relaxed between attacks. |
| early | 2 × Early | That kick hit the guard. Wait for it to drop and the target to light. |
| sharp / clean | first Sharp | That's the timing. Go as soon as the target lights. |
| counter | first Counter | Counter landed before they covered. |
| cover | 2 × Late counter | Press the counter during blockstun — it starts the moment you can move. |
| jumped | 2 × Jumped in | Let them commit first. Defend, then counter. |

- **Phones:**
  - the tip is narrower, with its actions stacked below the text ("Turn off tips" · "Dismiss");
  - in portrait it sits under the hint line, full width minus 24 px.

---

## 7. Results

The existing training summary keeps its ink column, type and actions. Only the facts and copy change.

### 7.1 Facts

| Drill | Fact 1 | Fact 2 | Fact 3 | Fact 4 |
|---|---|---|---|---|
| Read and defend | Score (out of 100) | Reads *n* of N (pass mark) | Median reaction (ms, from the tell) | Best at [tier] |
| Find the opening | Score | Clean openings *n* of N | Sharp (count) | Best at [tier] |
| Counter the recovery | Score | Counters *n* of N | Median counter gap (ms, after you could move) | Best at [tier] |

Below the facts:

- **Outcomes:** plain counts on one line, for example "Read 8 · Guard held 1 · Late 1".
- **Next step:** one line, chosen from the most frequent miss outcome.
- **Progress line:** "Advanced training · x of 3 drills · y of 9 tiers".
- There is no "Toward … belt" block on advanced results, and no charts, badges or medals.

### 7.2 Title and primary action

| Result | Title | Primary | Quiet actions |
|---|---|---|---|
| Passed, higher tier exists | Passed | **Next: [tier]** | Retry · Training menu · Watch replay · Main menu |
| Passed Fight Pace | Passed | **Next drill: [name]** (after the last drill: Training menu) | Retry · Training menu · Watch replay |
| Not yet | Not yet | **Retry** | [Lower tier] · Training menu · Watch replay · Main menu |

A pass plays the existing `chime`. Nothing visual is added beyond the title.

### 7.3 Next-step copy

| Most common miss | Line |
|---|---|
| Guard held | One guard was already up when the tell began. Let it drop between attacks: you read faster from a relaxed stance. |
| Late (read) | Raise your guard as the guard drops — watch the hip, not the foot. |
| Bit the feint | Fakes caught you. After a tell with no attack, let your guard down again. |
| Early | Kicks hit the guard. Wait for the target to light. |
| Wrong target | Check the hint line before you kick. |
| Missed | Go the moment the target lights. |
| Late (counter) | Press the counter during blockstun; lead kicks are fastest. |
| Jumped in | Let them commit first. Defend, then counter. |
| None (clean run) | Clean run. Try the next tier. |

### 7.4 Responsive layout

| Viewport | Layout |
|---|---|
| Desktop and tablet | The existing left ink column, 460 px (432 on tablet) |
| Landscape ≤ 500 high | **Full-bleed ink at 0.9** in two columns. Left: context, title, four facts in one row, outcomes and next step. Right, 300 px: primary 48 px, then four quiet actions in a 2 × 2 grid. Everything fits without scrolling at 740×360. |
| Portrait | Full-bleed ink at 0.9. Facts in a 2 × 2 grid, the primary button at the bottom, quiet actions in a 2 × 2 grid. |

---

## 8. Progress screen (S5)

- **Overview:** the numerals become three: **Matches**, **Training 9 / 9** (core, unchanged) and **Advanced 1 / 3**, with "drills · 2 of 9 tiers" underneath.
- **Under the numerals:** "Advanced training · highest tier passed", with one row per drill showing Steady, Sharp, Fight Pace or Not started. Rows use the existing row style.
- **Caption:** "Separate from belts and the core nine. Passing Steady completes a drill."
- **Phones:** the third numeral wraps under the first two (two-column grid), and the rows stay full width.

---

## 9. Responsive matrix

| Screen | 1440×900 | 1024×768 | 844×390 | 740×360 | 390×844 | 375×667 |
|---|---|---|---|---|---|---|
| Selection | C1 | C3 | C4 | C5 | C2 | C6 |
| Live feedback | D1–D3 | (as desktop) | D4 | D5 | D6 | (as 390) |
| Results | E | E2 | E3 | (as E3) | E4 | (as E4) |
| Flow | F1 | — | — | — | F2 | — |

---

## 10. Accessibility, motion and performance

- **Elements:** real buttons and native radios. Focus is shown with the brass ring only.
- **Contrast:** text is at least 4.5:1 over the scrim or ink. HUD text over the 3D scene uses a double text shadow (0 1 px 2–3 px #000 plus a soft 5–6 px halo).
- **Colour is never the only signal:**
  - the tell is also body movement, ring size and sound;
  - the target zone is also a word on the hint line.
- **Reduced motion:** no ring contraction or pulse, toasts fade only, and screens fade.
- **Performance:** no new meshes, textures, shaders, fonts or dependencies. The ring stays one draw call. UI changes are DOM-only lines inside existing components.

---

## 11. Design-fidelity acceptance

- [ ] The nine core activities, the **x / 9** count, belts and achievements look and behave exactly as before.
- [ ] The Advanced group with its counts appears on every size listed in §9, and tier selection follows §4.1.
- [ ] Touch targets meet §4.6 on a 375×667 phone, and "Fight Pace" never truncates.
- [ ] The Steady coral ring closes from 1.9× to 1.0×. It is static under reduced motion or Reduce flashes. It never appears at Sharp or Fight Pace.
- [ ] Feint and real attack are indistinguishable for the first 12 ticks, in visuals and sound.
- [ ] The advanced opening ring is `#FFE27A` at 1.0 with no pulse; body 1.25×, head 0.95×. The core activities are unchanged.
- [ ] One toast per attempt and one coach tip at a time, using the §6 copy exactly. No milliseconds during play.
- [ ] Results follow §7, including the landscape two-column layout. No belt block on advanced results.
- [ ] Cue sounds are silent when muted and follow the SFX volume, and the "Tell" and outcome announcements are present.
- [ ] Every screen works with keyboard, gamepad and touch.

---

## 12. Findings outside the scoped screens

1. **Landscape Training screen (existing).**
   - At 844×390 and 740×360 today, the Training list shows about one row, and at 844 the button's "Enter" hint is clipped at the right edge.
   - C4 and C5 use a compact header with two columns so the advanced drills are reachable.
   - Applying the same compact header to the core groups is recommended, because it is the same screen. It is a CSS-level change for `max-height: 500px`, and the core content is unchanged.
2. **Landscape training summary (existing).**
   - Today's summary clips its facts at 844×390.
   - E3's two-column layout is specified for advanced results. Using it for core results too is recommended but optional.

---

## 13. Package contents

```
DOJANG_Phase15_Handoff/
  DOJANG_PHASE_15_DESIGN_HANDOFF.md   this document
  screens/      every P15 board as PNG (phones at 2×)
  flows/        static captures of each clickable-flow state (D01–D12 desktop, M01–M05 phone)
  assets/cue-renders/   real in-game renders: Round 1 cue options, opening ring before/after, closing sequence
  source/project/       the .dc.html source of every P15 board
  source/canvas-p15.json   board positions and titles on canvas page p15
  source/make_p15*.py, common.py   board generators (reference only)
```
