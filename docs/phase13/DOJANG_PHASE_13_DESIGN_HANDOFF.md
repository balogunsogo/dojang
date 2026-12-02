# DOJANG — Phase 13 Design Handoff: New Arenas

**Status:** approved design, ready to implement.
**Base:** `main` at `03ab263` (Phase 12B replay export and replay skip icons merged).
**Audience:** the engineer, or the Claude Code session, building Phase 13.

This document stands alone: you don't need the design conversation or access to the Design canvas. Every board is exported to `screens/` as PNG at 2×. Every render is in `renders/`. The scratch prototype that produced the renders is in `reference/`.

> **No production code was changed in this phase.** The renders come from a scratch lab page, `?lab=arena`, that was never committed. Its arena builders are included in `reference/` as a construction reference, not as code to ship.

---

## 1. Summary

DOJANG goes from one environment to four. The existing Dojang stays exactly as it is and remains the default. Three new arenas are added:

| # | Name | Id | Identity in one line |
|---|---|---|---|
| 01 | The Dojang | `dojang` | Existing Korean training hall. **Unchanged.** |
| 02 | Championship Arena | `championship` | A dark competition bowl and crowd, with one bright pool of light on a navy field. |
| 03 | Courtyard | `courtyard` | A walled court beside a hanok pavilion, under a morning sky, on a cedar deck. |
| 04 | Community Gym | `gym` | A club gym after work: block walls, green puzzle mats, kit along the walls. |

### Approved decisions

1. All three directions are approved, as refined here.
2. **Championship Arena:** a square navy field of play. No octagon.
3. **Courtyard:** morning light and atmosphere.
4. **Community Gym:** green and grey puzzle mats.
5. **The Dojang Open travels:** the quarterfinal is in the Community Gym, the semifinal in the Dojang and the final in the Championship Arena. The Courtyard is available in every other mode.

### Non-negotiables

Arenas are **cosmetic**. Nothing below may change:

- combat boundaries, collision, spawn positions (2.4 m apart on z), movement, reach, hit detection;
- animation timing, scoring, knockouts and knockdowns, AI, rollback netcode;
- tournament rules, the coordinate system, and the gameplay and replay camera clamps.

---

## 2. What the current code gives us

- **One builder, three callers.** `buildDojang(quality)` in `src/game/render/Dojang.ts` returns `{ group, sun, dispose }`. It is called by:
  - `GameSession.init()`, for matches;
  - `MenuStage`, for the menu;
  - `Replay.tsx`'s `Hall`, for the standalone replay viewer.
- **Camera boxes are fixed.**
  - `CameraRig` clamps the gameplay camera to ±6.6 m in x and z and 0.4–4.2 m in height.
  - `replay/player.ts` clamps replay cameras to ±5.9 m and a 3.5 m ceiling. Its presets are broadcast, side and close.
  - Both cameras look inward at the fighters.
- **The playing area is fixed.** `ARENA_HALF = 4.0`, and the mat grid is 10 × 10 one-metre tiles. Competitive's `boundary` is 4.0 m, and `Effects` draws its boundary line, so every floor gets that line on top.
- **Background and exposure are set by the screen.**
  - `MatchScreen.tsx` and `Replay.tsx` set `<color attach="background" args={['#1a1510']}>` and `toneMappingExposure = 1.05`.
  - The camera is `fov 50, near 0.1, far 60`.
- **Budgets.** `docs/PERFORMANCE.md` targets ≤ 40 draw calls (≤ 25 ideally) and ≤ 150k triangles per frame. Recorded match figures are 19–23 draw calls.
- **Network config.** `NetClient.MatchCfg` is `{ mode, round }` and travels in the `cfg` and `start` messages.
- **Replay metadata.** `ReplayMeta` in `replay/recorder.ts` holds ids, belts, names, mode and so on. It does not record an arena yet.

---

## 3. Architecture

### 3.1 The arena interface

Add `src/game/render/arenas/` with one builder per arena and a registry:

```ts
export type ArenaId = 'dojang' | 'championship' | 'courtyard' | 'gym';

export interface ArenaHandle {
  group: THREE.Group;
  sun: THREE.DirectionalLight;              // as DojangHandle
  background: THREE.Color;                  // flat clear colour (the Courtyard's sky dome is geometry; its clear colour matches the horizon)
  fog: THREE.Fog | null;
  exposure: number;                         // toneMappingExposure while this arena is shown
  dispose(): void;
}

export const ARENAS: Record<ArenaId, { name: string; build(q: QualityProfile): ArenaHandle }>;
export function buildArena(id: ArenaId | undefined, q: QualityProfile): ArenaHandle; // unknown id → dojang
```

- Turn `buildDojang` into `ARENAS.dojang.build` **without changing its output**. Background `#1A1510`, no fog, exposure 1.05: exactly today's values.
- **GameSession** takes `arena?: ArenaId` in its options. It calls `buildArena`, adds the group, and applies the arena's background, fog and exposure to the scene and renderer. On dispose it restores them.
- **Replay.tsx `Hall`** builds `buildArena(meta.arena, quality)` and applies the same three values.
- **MenuStage** keeps the Dojang. It does not change in this phase.
- **Only one arena exists at a time.** It is built at match start and disposed with the session. Never preload the others.

### 3.2 Where the arena id comes from

| Mode | Source |
|---|---|
| Arcade, Competitive | `settings.arena` (persisted, default `'dojang'`), chosen in Sparring setup |
| Training | `settings.arena`, chosen on the Training screen |
| Couch (same device) | `settings.arena`, chosen on the couch setup |
| Online | The host's `settings.arena`, sent as `MatchCfg.arena`. The guest uses the received value; an unknown id falls back to `'dojang'`. |
| The Dojang Open | Derived from the stage: `qf → 'gym'`, `sf → 'dojang'`, `f → 'championship'`. Never stored as a choice. |
| Replay viewer / export | `ReplayMeta.arena` (missing → `'dojang'`) |

- **Settings migration.** Add `arena: ArenaId` to settings with default `'dojang'`. Existing saves get the default, so existing players keep the Dojang.
- **Netcode.** Add `arena?: ArenaId` to `MatchCfg`. It is never part of the input stream, the snapshot or rollback state. An older peer without the field simply plays in the Dojang.

---

## 4. Shared rules for every arena

1. **Same playing area.** The floor covers the 10 m grid, flush at 3.5 cm like the mats. A visible boundary marking sits at 4.0 m, and Competitive's line draws on top. Fighters stay at y = 0.
2. **Finished beyond the camera boxes.** Walls or scenery sit beyond 7 m on all four sides, and there is something overhead. No camera inside ±6.6 m (gameplay) or ±5.9 m (replay) can see a void, a back face or an unfinished edge.
3. **Keep-out band.**
   - Nothing but the floor and its markings sits over the mat grid.
   - Prop footprints stay beyond ±6.4 m in x or z, in the wall band.
   - A camera at its 6.6 m limit is looking inward, so props behind it are never in view. The floor-level camera stays clear.
4. **Far plane.** Everything visible lies within 50 m of centre. A camera can sit up to 9.3 m from centre, so this keeps all geometry inside the existing 60 m far plane.
5. **Fog never reaches the fighters.** The nearest fog start is 12 m.
6. **Readability.**
   - Faces lit by a single shadowed key light.
   - White doboks keep their folds: exposure is set per arena.
   - Blue and red gear stays distinct from the floor.
7. **Static.** No animation, particles, weather, crowd motion or real-time reflections. Slow-motion replays therefore need nothing special.
8. **Construction.**
   - Procedural geometry, with statics merged per material using vertex colours.
   - Instancing for repeats, and small canvas textures (≤ 512 px).
   - No downloaded models or textures, no post-processing, no extra WebGL contexts.

---

## 5. Arenas

### 5.0 Arena 01 — The Dojang (`dojang`)

Unchanged. Wrap it in the new handle with today's background (`#1A1510`), no fog and exposure 1.05.

### 5.1 Arena 02 — Championship Arena (`championship`)

A big, dark competition bowl with one bright pool of light on the field. The scale comes from what surrounds the mat; the field is the same 10 m grid and 4.0 m boundary as today.

**Board images:** `screens/arena-02-championship/` (overview, cameras, plan, look). **Renders:** `renders/championship/`.

#### Spatial layout and dimensions

| Element | Size and position |
|---|---|
| Field of play | 10 × 10 m grid; boundary at ±4.0 m; safety ring 4.0–5.0 m |
| Apron | ±5.15 m, 0.3 m wide, flush |
| Officials’ table | x 6.8–7.6 m, 4.2 m long, 0.8 m high; three chairs behind it |
| Coach chairs | (−6.9, ±5.6): Chung at −z, Hong at +z |
| Barrier | 1.0 m glass-look wall at ±9.4 m |
| Stands | 9 tiers from 9.6 m to 17.3 m, 0.85 m deep, 0.48 m rise; aisles at ±5 m |
| Bowl wall | ±18.2 m, 14 m high; roof plane at 14 m |
| Truss | Square at ±6.3 m, 7.4 m high; 16 light banks |
| Scoreboard | 2.6 m cube face at 10–10.7 m above centre, static |
| Banners | 12 × (1.6 × 6.4 m) on the bowl walls at 9.2 m |

#### Atmosphere

- **Background:** #0D0E11
- **Fog:** #101217 from 12 m to 38 m
- **Tone-mapping exposure:** 0.90 (ACES filmic, as the match uses today)

#### Lighting configuration

| Light | Colour | Intensity | Position / settings | Shadows |
|---|---|---|---|---|
| Hemisphere | #DFE6F2 / #2B2C30 | 0.55 | — | No |
| Key (directional) | #F6F7FF | 1.9 | (2.5, 12, 1.5) → origin | Yes, ±5.5 m frustum |
| Fill (directional) | #FFE9CF | 0.7 | (−6, 5, −4) | No |
| Pool (spot) | #FFFFFF | 22 high/medium, 12 low | (0, 13, 0), angle 0.62, penumbra 0.6, range 22 m | No |

#### Materials

All materials are `MeshStandardMaterial` unless marked unlit (`MeshBasicMaterial`). Static geometry uses vertex colours on one shared material per arena, as `Dojang.ts` does.

| Material | Base colour | Notes |
|---|---|---|
| Sports floor | #26282C | Canvas 256² with faint speckle, repeat 10×10 over 48 m. Roughness 0.6. |
| Field of play | #1D3F78 | Instanced 1 m tiles; alternate tiles #1C3C73. Roughness 0.82. |
| Safety ring | #6B7079 | Outer ring of the 10×10 grid (4.0–5.0 m). |
| Boundary paint | #E9ECEF | 6 cm line at 4.0 m, merged into the statics. |
| Apron | #121315 | 0.3 m black edge around the field. |
| Stands | #202226 | Alternate tiers #25272B. Vertex colour, roughness 0.85. |
| Bowl walls | #1C1E22 | Back walls at 18.2 m, 14 m high. |
| Officials’ table | #1B1D21 | Brass front panel #C9A062. |
| Coach chairs | #2D5FA8 | Hong corner #B8322C. |
| Truss | #2A2C30 | Metalness 0.3, roughness 0.6. |
| Light banks | #F4F6FF | Unlit (MeshBasic), instanced. |
| Ribbon band | #C9A062 | Unlit band at 5.3 m around the bowl. |
| Banners | #15120F | Canvas 160×640: ink ground, brass rules, “THE DOJANG OPEN” and 도장. |
| Crowd | #5A6474 | 10-colour clothing palette (light, dark, navy, oxblood, tan) and 5 skin tones; flat, unlit-looking. |

#### Environmental props

| Prop | Construction | Tiers |
|---|---|---|
| Officials’ table and chairs | Merged boxes; brass front reads as the event’s colour | All tiers |
| Coach chairs (blue, red) | Two boxes each, merged | All tiers |
| Stands and aisles | Merged tier boxes per side | All tiers |
| Seated crowd | One InstancedMesh body + one InstancedMesh head (20-tri icosahedron) | Bodies all tiers (62% seats high/medium, 40% low); heads high/medium only |
| Truss and light banks | Merged truss; instanced unlit lamp boxes | All tiers |
| Four-sided scoreboard | One plane material ×4, static canvas | All tiers |
| Event banners | One InstancedMesh of 12 planes | High/medium; 4 on low |
| Ribbon band | One open cylinder, unlit | All tiers |

#### Camera notes

- Every replay camera stays inside ±5.9 m and looks inward, so behind the fighters there is always a stand, the officials’ table or the barrier. No voids.
- Portrait (9:16) close-ups need the stands to be at least 9 m tall behind the field; they are 14 m. The top of a portrait frame shows the truss and dark roof, never an edge.
- The floor-level camera sees the black apron, then the barrier. The barrier is solid to 1.0 m so nothing under the stands is visible.
- The roof is an unlit dark plane at 14 m; the gameplay camera tops out at 4.2 m, so it can never look past its edge.

#### Quality variants

| Tier | What changes |
|---|---|
| High | Shadows 2048, all 1,000 spectators with heads, 12 banners, spot 22. |
| Medium | Shadows 1024, crowd with heads, 12 banners. |
| Low | No shadows (blob shadows as today), 40% crowd occupancy, no heads, 4 banners, spot 12. |


### 5.2 Arena 03 — Courtyard (`courtyard`)

A walled training court (madang) beside a small pavilion, under a morning sky. A flush cedar deck replaces the mats and carries an inlaid boundary at 4.0 m.

**Board images:** `screens/arena-03-courtyard/` (overview, cameras, plan, look). **Renders:** `renders/courtyard/`.

#### Spatial layout and dimensions

| Element | Size and position |
|---|---|
| Deck | 10 × 10 m, flush (3.5 cm like the mats); boundary inlay at ±4.0 m |
| Edge stones | ±5.45 m, 0.4 m wide |
| Pavilion | Centre z −10.2 m; plinth 7.6 × 4.6 × 0.6 m; 8 columns 2.6 m; roof ridge at 5.2 m |
| Gallery | Centre x +13.1 m; 2.6 × 26 m; posts every 2.4 m; roof ridge at 4.1 m |
| Walls | x −12.5 m and z −16.5 m; 1.7 m high with tile caps; gate gap 6 m at z +14 m |
| Gate | Two posts at x ±1.6 m, 3.2 m, small roof |
| Lanterns | (±6.4, −7.0), 1.5 m: footprints beyond 6.4 m in z |
| Pines | 6 (4 on low) between 9 and 15 m from centre |
| Distant trees | 26 (14 on low) at 19–28 m |
| Ridgelines / sky | Cards at 30, 37, 44 m; sky dome radius 48 m (inside the 60 m far plane from any camera position) |

#### Atmosphere

- **Background:** Sky dome (gradient #7FA3C4 → #B9CFDC → #E7E2D3)
- **Fog:** #CFD8D8 from 22 m to 52 m
- **Tone-mapping exposure:** 0.82 (ACES filmic, as the match uses today)

#### Lighting configuration

| Light | Colour | Intensity | Position / settings | Shadows |
|---|---|---|---|---|
| Hemisphere (sky) | #CFE0EF / #8F846F | 1.0 | — | No |
| Sun (directional) | #FFE7C4 | 3.0 | (−7, 9, 5) → origin: low morning angle | Yes, ±7 m frustum |

#### Materials

All materials are `MeshStandardMaterial` unless marked unlit (`MeshBasicMaterial`). Static geometry uses vertex colours on one shared material per arena, as `Dojang.ts` does.

| Material | Base colour | Notes |
|---|---|---|
| Packed earth | #CBC2B0 | Canvas 256² speckle, repeat 24×24 over 90 m. Roughness 1. |
| Cedar deck | #B48A5A | Canvas 512×256, 16 boards with grain, repeat 1×2. Roughness 0.7. |
| Boundary inlay | #4A2C19 | 10 cm band at 4.0 m, flush with the deck. |
| Deck frame | #3A2414 | 18 cm frame around the 10 m deck. |
| Edge stones | #A9A294 | Granite border at 5.45 m. |
| Plinth stone | #B3AB9C | Pavilion and gallery bases. |
| Timber | #6B3F26 | Columns; beams #5A3420; floor boards #7A5234. |
| Dancheong band | #1F6B4F | With a #B8322C rule under the eaves. |
| Plaster wall | #CBBFA8 | Stone base #7D7466. |
| Roof tiles | #3B3D40 | Underside #5A3A24, ridge #E8E2D6. |
| Hanji panels | #E9E1CF | Gallery back wall; lattice frames #A07A52. |
| Pine canopy | #466B43 | Lower pads #3D5A3A; trunk #7A4A33. |
| Distant trees | #3F5A40 | Alternate #4D6B4A; flat-shaded masses. |
| Ridgelines | #8EA0A8 | Nearer #6F8679, nearest #4F6A55. Alpha cards. |

#### Environmental props

| Prop | Construction | Tiers |
|---|---|---|
| Pavilion (jeongja) | Merged plinth, columns, beams, railing, steps; roof from one deformed plane | All tiers |
| Roofed gallery (haengnang) | Merged posts, hanji wall, lattice frames; one roof | All tiers |
| Gate and walls | Merged boxes with tile caps | All tiers |
| Hall roof beyond the wall | One roof + a plain hall box | All tiers |
| Stone lanterns, bench, kick post, paddle rack | Merged boxes and cylinders | All tiers |
| Korean red pines | Leaning trunk + 4 flattened canopy pads each | 6 high/medium, 4 low |
| Distant tree masses | Icosahedra merged into one mesh | 26 high/medium, 14 low |
| Sky dome and ridgelines | 1 sphere + 3 open cylinders, gradient and silhouette canvases | All tiers |

#### Camera notes

- Under open sky, every side must be finished: pavilion (−z), gallery (+x), gate (+z), wall and trees (−x). Any replay camera inside 5.9 m sees one of them plus sky.
- The sky dome (48 m radius) and the three ridgeline cards (30, 37, 44 m) ignore fog and depth writes. A camera can sit up to 9.3 m from centre, so 48 m keeps the whole dome inside the existing 60 m far plane; no camera setting changes.
- Portrait close-ups frame fighters against the wall line and the pines; the horizon sits in the top third.
- Floor-level camera: the deck frame and edge stones fill the foreground; the 3.5 cm deck never shows a gap at the ground.

#### Quality variants

| Tier | What changes |
|---|---|
| High | Shadows 2048 with a ±7 m frustum, 6 pines, 26 distant trees. |
| Medium | Shadows 1024, 6 pines, 26 distant trees. |
| Low | No shadows (blob shadows), 4 pines, 14 distant trees. The sky and roofs carry the identity. |


### 5.3 Arena 04 — Community Gym (`gym`)

An everyday club gym after work: painted block walls, green puzzle mats with a taped square, steel trusses, and kit everywhere but tidy.

**Board images:** `screens/arena-04-gym/` (overview, cameras, plan, look). **Renders:** `renders/gym/`.

#### Spatial layout and dimensions

| Element | Size and position |
|---|---|
| Room | 14.4 × 14.4 m (walls at ±7.2 m), ceiling 4.5 m |
| Mats | 12 × 12 puzzle tiles: green field ±5 m, grey outer ring 5–6 m |
| Tape | Boundary square at ±4.0 m, centre cross |
| Shelves | Back wall (−z), x −5.6 to −3.2 m, three shelves to 1.8 m |
| Paddle rack | Back wall, x 0.5–2.5 m at 1.6 m |
| Freestanding bags | (6.8, −6.2), (6.8, −4.9): footprints beyond 6.4 m |
| Chairs, bench, kit bags | −x wall, beyond 6.6 m |
| Counter and door | +z wall: counter x 3.6–5.6 m, door at x 2.4 m |
| Mirror | +x wall, 10 × 2.1 m at 0.95–3.05 m |
| Windows | −x wall, four 1.8 × 0.7 m clerestories at 3.55 m |

#### Atmosphere

- **Background:** #1A1714 (never visible: the room is closed)
- **Fog:** None
- **Tone-mapping exposure:** 1.00 (ACES filmic, as the match uses today)

#### Lighting configuration

| Light | Colour | Intensity | Position / settings | Shadows |
|---|---|---|---|---|
| Hemisphere | #FFF6E8 / #6F6A60 | 1.35 | — | No |
| Key (directional) | #FFF3E2 | 2.0 | (1.5, 9, 2.5): near-overhead, like the strips | Yes, ±5.5 m frustum |
| Dusk fill (directional) | #A8C4E6 | 0.55 (0.4 low) | (−6, 4, 1): from the clerestory windows | No |

#### Materials

All materials are `MeshStandardMaterial` unless marked unlit (`MeshBasicMaterial`). Static geometry uses vertex colours on one shared material per arena, as `Dojang.ts` does.

| Material | Base colour | Notes |
|---|---|---|
| Sealed concrete | #8D8A83 | Floor beyond the mats. Roughness 0.7. |
| EVA puzzle mat | #5F6D55 | Canvas 128² with interlock teeth; outer ring tinted #9AA093. Roughness 0.9. |
| Floor tape | #F2EFE8 | 5 cm square at 4.0 m and a 40 cm centre cross. |
| Block wall | #D8D3C8 | Canvas 256² block coursing, repeat 7×2.2. |
| Dado band | #2F5D8A | 1.0 m painted band; skirting #2A2A2A. |
| Pilasters | #CFC9BD | Every 4.8 m. |
| Steel | #5A5E63 | Trusses every 2.8 m; duct #A7ABB0. |
| Shelving | #6B4A2C | Uprights #4A3220. |
| Gear | #B8322C | Blue #2D5FA8, helmets #E8E2D4, paddles add #E8C12C. |
| Bags | #1C1C1C | Column #2F2F2F, red band #B8322C. |
| Chairs | #2F5D8A | Plastic, frames #333333. |
| Timber | #A0784E | Bench and counter; counter top #ECE6DA. |
| Mirror | #6C767C | Canvas 512×128 painted reflection, roughness 0.15, metalness 0.4. |
| Light strips | #FBF6EA | Unlit, instanced. Windows #8FB2D6 unlit. |

#### Environmental props

| Prop | Construction | Tiers |
|---|---|---|
| Hogu and helmet shelves | Merged boxes | All tiers |
| Kicking-paddle rack | Merged boxes | All tiers |
| Freestanding bags | Merged cylinders | All tiers |
| Chairs, bench, kit bags, cooler, mat stack | Merged boxes | All tiers |
| Reception counter and door | Merged boxes | All tiers |
| Posters: tenets, timetable, belt board | Three canvas planes (256 px wide) | All tiers |
| Mirror wall | One plane, painted reflection | All tiers |
| Trusses and duct | Merged boxes and one cylinder | All tiers |

#### Camera notes

- The room envelope matches the Dojang (walls beyond 7 m, ceiling above 4.2 m), so the existing camera clamps already keep every camera inside the room.
- Every prop’s footprint is in the 6.4–7.2 m wall band. The camera can reach 6.6 m, but there it is looking inward, so props behind it are never in view. The mat stack (12.5 cm) is the only object further in.
- Portrait frames reach the ceiling: the strip lights, trusses and duct fill the top of a 9:16 frame, so it never shows an edge.
- The mirror is a painted texture: it never needs a second render and reads the same from every angle.

#### Quality variants

| Tier | What changes |
|---|---|
| High | Shadows 2048, all props. |
| Medium | Shadows 1024, all props. |
| Low | No shadows (blob shadows), dimmer dusk fill. Same props: they are merged into one mesh, so they cost one draw call. |


### 5.4 Geometry construction notes

- **Merged statics.** Follow `Dojang.ts`:
  - build each box or cylinder in world space and paint a vertex colour;
  - convert indexed geometry to non-indexed before merging, so mixed sources merge cleanly;
  - call `mergeGeometries` once per material.
- **Hanok roofs (Courtyard).** Each roof is one `PlaneGeometry(1, 1, 18, 10)` whose vertices are displaced. With u running along the ridge and v front-to-back, both in −1..1:

  ```
  y = rise × (1 − |v|^0.72) + |u|^6 × |v|^2 × rise × 0.38
  ```

  This gives a concave sweep from the ridge and lifted eave corners. Add a darker underside offset 6 cm down (with the winding flipped) and a pale ridge box. Roofs are double-sided.
- **Pines (Courtyard).** Each pine is:
  - a leaning six-sided trunk, 0.09–0.16 m radius and 4.2 m tall at scale 1, tilted 0.18 rad;
  - four `IcosahedronGeometry(1, 1)` canopy pads, flattened to about 30% height.

  All trees merge into one mesh with flat shading.
- **Sky and hills (Courtyard).**
  - One `SphereGeometry(48, 24, 12)` with a 16 × 256 gradient canvas, back faces, `fog: false`, `depthWrite: false`.
  - Three open `CylinderGeometry` rings (radius 44, 37 and 30 m) with silhouette canvases (2048 × 256, alpha), set to `renderOrder` −10, −9 and −8.
- **Crowd (Championship).**
  - Bodies: one `InstancedMesh` of `BoxGeometry(0.34, 0.5, 0.3)`, with per-instance colour from the clothing palette and slight scale variation.
  - Heads: one `InstancedMesh` of `IcosahedronGeometry(0.1, 0)` placed from each body's matrix.
  - Seats on a 0.5 m pitch, skipping the aisles at ±5 m. Occupancy is seeded, so it is the same every match.
  - Neither mesh casts shadows.
- **Stands (Championship).** Nine tier boxes per side, each 0.85 m deep with a 0.48 m rise. Add the aisles as tilted thin boxes, plus the barrier and the bowl wall, all merged.
- **Puzzle mats (Gym).** One 128² canvas tile with interlock teeth drawn on two edges. The 12 × 12 grid is an `InstancedMesh`, and the outer ring is tinted grey via instance colour.
- **Fake mirror (Gym).** A 512 × 128 canvas: a vertical gradient (light top, darker floor band), three slanted light streaks and dark panel joints. Roughness 0.15, metalness 0.4. No reflection pass.

---

## 6. Camera, replay and export compatibility

The renders in `renders/<arena>/` were made with:

- the **real `CameraRig`** (gameplay view);
- the **replay preset formulas and clamps copied from `replay/player.ts`** (broadcast, side and close);
- a floor-level study camera at 0.45 m.

Landscape renders are 1280 × 720 and portrait renders 720 × 1280, the Replay Studio export sizes.

| Requirement | How it is met |
|---|---|
| Broadcast camera | Every arena is finished on the side opposite any camera. The Championship stands and the Courtyard pavilion and gallery fill the frame. |
| Side camera | Low camera, so the far wall fills the frame. Every arena's far walls reach at least 1.7 m (Courtyard walls), with roofs or stands behind them. |
| Close-up camera | The frame is mostly fighters, and the background is always finished geometry. |
| 16:9 | Unchanged framing logic. |
| 9:16 | Portrait frames reach high: the Championship bowl wall is 14 m with a dark roof, the Courtyard shows sky, and the Gym shows lights, trusses and duct. None of them show an edge. |
| Knockout / floor-level | The floor is a continuous plane (48 m, 90 m and 14.4 m), so no ground edge is ever visible. The Courtyard deck's frame and edge stones sit flush. |
| The match's arena in its replay | `ReplayMeta.arena` is written by `GameSession` when it creates the recorder. In-match replays reuse the live scene; the standalone viewer builds that arena; the exporter renders the viewer's scene. |
| Slow motion | Arenas are static. Nothing needs to be time-scaled. |

**Data change:** `ReplayMeta.arena?: ArenaId`. An unknown or missing value plays in the Dojang.

---

## 7. Arena selection UI

**Boards:** `screens/ui/`. Desktop is 1440 × 900, phone landscape 844 × 390 and phone portrait 390 × 844, plus a states and input board.

### 7.1 Component: `ArenaPicker`

- A `radiogroup` labelled **Arena**, with four `radio` tiles, each a 16:9 thumbnail plus the arena name. It follows the existing `Segmented` pattern, so moving with the arrow keys also selects.
- **States:**
  - **Selected:** 2 px fg ring (`#EFE6D8`), full-opacity image, name in fg at weight 600.
  - **Unselected:** 1 px hairline (fg 18%), image at 78% opacity, name in muted (`#A99F90`) at weight 500.
  - **Focus:** the standard 2 px brass (`#C9A062`) outline at 4 px offset.
- **Sizes:**

  | Viewport | Layout | Tile |
  |---|---|---|
  | Desktop and tablet | 4 in a row in the 460 px column | 104 × 58 image |
  | Phone landscape | 4 in a row | 176 × 99 |
  | Phone portrait | 2 × 2 grid | 164 × 92 |
  | Under 360 px | 2 × 2 grid | Name only below 120 px |

  The touch target is at least 44 px tall including the name.
- **Desktop preview:** the selected arena is shown at 420 × 236 at the bottom right, with its name (17 px, 600) and one line of description (14 px, muted). Phones omit the preview.
- **Thumbnails:** four static WebP files at 320 × 180, under 10 KB each (`assets/thumbnails/`), rendered from the arenas themselves. They are build assets, not runtime renders, so the menu never loads another arena.

### 7.2 Placement

| Screen | Placement |
|---|---|
| Sparring setup (`SparSetup` in `Menu.tsx`) | After Round length in Competitive, after Opponent in Arcade |
| Training (`TrainingSelect`) | In the activity detail column, above the Begin button |
| Play a friend, same device | On the couch setup screen |
| Play a friend, online, host | In the lobby, beside round length. The value goes in `MatchCfg`. |
| Play a friend, online, guest | Read-only line: “Arena · Courtyard · the host’s choice”. If the guest's build doesn't know the id: “Arena · The Dojang (your version doesn’t have the host’s arena)”. |
| The Dojang Open | No picker (see §8) |

### 7.3 Input

| Action | Keyboard | Gamepad | Touch |
|---|---|---|---|
| Move between arenas | ← → (↑ ↓ in the 2 × 2 grid) | D-pad / left stick | — |
| Choose | Moving selects | Moving selects | Tap |
| Leave the group | Tab / Shift+Tab; ↓ from the last row | ↓ to the primary | — |
| Start | Enter | A (Cross) | Tap the primary |
| Back | Esc | B (Circle) | ← button |

Copy:

- **Group label:** “Arena”.
- **Names:** The Dojang · Championship Arena · Courtyard · Community Gym.
- **Desktop descriptions:**
  - “The training hall where it all started.”
  - “A competition bowl under the lights.”
  - “A walled training court beside a pavilion, under a morning sky.”
  - “An everyday club gym after work.”

---

## 8. The Dojang Open: venues by stage

**Boards:** `screens/open/`.

- **Venue mapping:** `venueFor(stage)` is a pure function: `qf → 'gym'`, `sf → 'dojang'`, `f → 'championship'`. Nothing is stored and nothing is chosen.
- **Background bouts** (QF2, SF2, and all remaining bouts after an elimination) are simulated headless as in Phase 11. They need no arena.
- **Resume** replays the bout from round one in its stage's venue.
- **Screen changes:**
  - **Entry:** “The road to the title” replaces the facts line. It has three rows: the stage, a 96 × 54 venue thumbnail, and the venue name with one muted line.
    - Quarterfinal: Community Gym, “Where every Open begins”.
    - Semifinal: The Dojang, “The home hall”.
    - Final: Championship Arena, “Under the lights”.
    - The brass tick sits on the next stage.
  - **Bracket:** a 12 px venue line under each column header (fg for the next stage, muted otherwise). The venue also appears in muted text after each row in “Your path”. The sentence names the next venue: “You beat Kim Jae-won 2–1 in the Community Gym. Next, Seed 1 Tunde Adeyemi in the Dojang.”
  - **Pre-match and match loading:** the context line becomes “The Dojang Open · No. 5 · Final · Championship Arena”.
  - **After a win:** the Next block reads “Next · Semifinal · in the Dojang”.
  - **Champion and history:** unchanged.

---

## 9. Performance budget

**Targets.** Stay within the existing budgets, and don't use the headroom just because it's there:

- **Draw calls:** ≤ 40 per match frame; aim to keep each arena within a few calls of the Dojang.
- **Triangles:** ≤ 150k.

**Prototype counts.** These come from the scratch lab, with SwiftShader, two fighters with headgear, and the shadow pass included in `renderer.info`. They are not shipped measurements and must be re-measured with the perf overlay after implementation. The same lab renders the current Dojang at 24 calls and 108.6k triangles.

| Arena | High: draw calls / triangles | Low: draw calls / triangles |
|---|---|---|
| The Dojang (reference) | 24 / 108.6k | 20 / 55.4k |
| Championship Arena | 18 / 141.8k | 14 / 77.9k (before dropping heads) |
| Courtyard | 17 / 114.8k | 13 / 60.7k |
| Community Gym | 20 / 110.3k | 16 / 57.2k |

- **The Championship crowd is the one real cost.** Implement the low-tier rules: 40% occupancy, no heads, 4 banners. If the high tier measures over budget on real devices, reduce occupancy to 50% before cutting anything else.
- **Textures.** All canvas textures are at most 512 px on the long side, and there are no downloads.
- **Thumbnails.** Four WebP files, about 36 KB in total, loaded only on the setup screens.
- **Memory.** One arena at a time. Dispose geometries, materials and canvas textures when the session ends, and verify with the perf overlay's geometry and texture counts returning to their menu values.

---

## 10. Quality variants (summary)

| Arena | High | Medium | Low |
|---|---|---|---|
| Championship | Shadows 2048; full crowd with heads; 12 banners | Shadows 1024; same props | No shadows (blob); 40% crowd, no heads; 4 banners; spot 12 |
| Courtyard | Shadows 2048 (±7 m frustum); 6 pines; 26 distant trees | Shadows 1024 | No shadows; 4 pines; 14 distant trees |
| Gym | Shadows 2048 | Shadows 1024 | No shadows; dimmer dusk fill (0.4) |

---

## 11. Assets and licensing

- No third-party assets. All geometry and textures are procedural (canvas) and written for DOJANG.
- The four selector thumbnails are DOJANG's own renders, so there are no licensing obligations.
- The Courtyard's architectural references (hanok pavilion, haengnang gallery, ilju-mun gate, dancheong colours) are generic traditional forms, not copies of a specific building.
- Fonts: unchanged. Banner and poster text uses the bundled Hahmlet and IBM Plex families through the canvas, as the Dojang's banner does today.

---

## 12. Mandatory vs optional

**Mandatory**

- The arena interface and registry, with the Dojang byte-for-byte unchanged.
- The three arenas as specified: floor, boundary marking, envelope, lighting, key props and low-tier rules.
- Background, fog and exposure applied per arena in matches and the replay viewer.
- `settings.arena`, the ArenaPicker in Sparring, Training and couch setup, the online host picker with guest read-only line, and the `MatchCfg.arena` fallback.
- The Open's venue by stage, with venue copy on Entry, Bracket and Pre-match.
- `ReplayMeta.arena`, so exports show the match's arena.
- The keep-out band and far-plane rule, checked with every replay preset at 16:9 and 9:16.

**Optional (can follow)**

- The desktop large preview in setup screens.
- Event banners and the ribbon band in the Championship Arena.
- The hall roof beyond the Courtyard wall.
- Gym posters beyond the tenets poster.
- The Championship scoreboard showing the live score (static is the baseline; a live score must not flash or animate).

---

## 13. Implementation order

1. **Arena interface:** registry, `buildArena`, Dojang wrapped unchanged, background/fog/exposure plumbing in GameSession and Replay. Verify the Dojang renders identically.
2. **Community Gym:** the simplest arena, and it proves the envelope and the keep-out band.
3. **Courtyard:** sky dome, roofs, pines, far-plane rule.
4. **Championship Arena:** stands, crowd instancing, truss, low-tier rules.
5. **Settings and ArenaPicker** in Sparring, Training and couch setup.
6. **Online:** `MatchCfg.arena`, host picker, guest line, fallback.
7. **The Open's venues** and copy.
8. **`ReplayMeta.arena`;** standalone viewer and export.
9. **Thumbnails** (render script plus WebP export), and the perf pass on real devices.

---

## 14. Acceptance criteria

1. The Dojang looks and performs exactly as before, and is the default for new and existing players.
2. Selecting an arena in Sparring, Training or couch setup plays the match in that arena. The choice is remembered.
3. Online, both players see the host's arena. A peer whose build doesn't know the id plays in the Dojang without desync or error.
4. In The Dojang Open, quarterfinals are in the Community Gym, semifinals in the Dojang and finals in the Championship Arena, including after resume. Entry, Bracket and Pre-match name the venue.
5. Every replay preset (broadcast, side, close) and both export formats (16:9, 9:16) show the match's arena with no void, back face or missing geometry, from either side of the fighters.
6. No arena changes fighter positions, boundaries, collision, scoring, AI, timing or netcode. Existing tests pass unchanged, and a determinism test (same inputs, any arena) produces identical simulation state.
7. Competitive's boundary line is visible on every floor.
8. Each arena stays within ≤ 40 draw calls and ≤ 150k triangles on high tier, measured with the perf overlay. Low tier follows §10.
9. Only one arena's resources are alive at a time: geometry and texture counts return to menu values after leaving a match.
10. The ArenaPicker works with keyboard, gamepad and touch, uses the standard focus ring and has accessible names. Reduced motion has nothing to change, because the picker has no animation.

---

## 15. Package contents

```
DOJANG_Phase13_Handoff/
  DOJANG_PHASE_13_DESIGN_HANDOFF.md      this document
  screens/                               every board as PNG at 2×
    00-direction/                        approved direction, comparison
    arena-02-championship/               overview, cameras, plan, look
    arena-03-courtyard/
    arena-04-gym/
    ui/                                  arena picker: desktop, landscape, portrait, states
    open/                                The Open travels: rules, entry, bracket
    replay/                              replay and export compatibility
    handoff/                             one-page summary
  renders/<arena>/                       every render at full size (JPEG, quality 92)
    game, wide, broadcast, side, close, ko (16:9);
    pbroad, pclose, pko (9:16); high, med, low (844×390); plan; prop1–3; thumb
  assets/thumbnails/                     dojang.webp, championship.webp, courtyard.webp, gym.webp (320×180)
  reference/                             arenas.prototype.ts and arenaLab.prototype.ts (scratch; construction reference only)
```
