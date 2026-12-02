// SCRATCH DESIGN PROTOTYPE (Phase 13 design lab). Not production code. Construction reference only.
import * as THREE from 'three';
import '../fonts.css';
import { FighterAnimator } from '../game/anim/FighterAnimator';
import { GUARD } from '../game/anim/poses';
import { CameraRig } from '../game/camera/CameraRig';
import { Fighter } from '../game/combat/Fighter';
import { START_GAP } from '../game/combat/CombatWorld';
import { buildDojang } from '../game/render/Dojang';
import { CHARACTERS, createCharacter, loadFighterAsset, type CharacterId } from '../game/render/characterFactory';
import { PROFILES, type QualityTier } from '../game/render/quality';
import { buildChampionship, buildCourtyard, buildGym, type ArenaHandle } from './arenas';

/**
 * Scratch (design comps, not shipped): ?lab=arena&arena=champ&view=game&w=1440&h=810&tier=high
 * Renders an arena with two real fighters from the gameplay camera, a replay
 * preset, an establishing shot or a top-down plan. Sets window.__labReady.
 */
export async function runArenaLab(root: HTMLElement) {
  const q = new URLSearchParams(location.search);
  const W = Number(q.get('w') ?? 1440);
  const H = Number(q.get('h') ?? 810);
  const arena = q.get('arena') ?? 'dojang';
  const view = q.get('view') ?? 'game';
  const tier = (q.get('tier') ?? 'high') as QualityTier;
  const side = Number(q.get('side') ?? 1);
  const gap = Number(q.get('gap') ?? START_GAP);
  const offX = Number(q.get('ox') ?? 0);
  const prof = PROFILES[tier];
  document.body.style.margin = '0';

  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(1);
  renderer.setSize(W, H);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.shadowMap.enabled = prof.shadows;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  root.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  let env: ArenaHandle;
  if (arena === 'champ') env = buildChampionship(prof);
  else if (arena === 'court') env = buildCourtyard(prof);
  else if (arena === 'gym') env = buildGym(prof);
  else {
    const d = buildDojang(prof);
    env = { group: d.group, sun: d.sun, background: new THREE.Color('#1a1510'), fog: null, exposure: 1.05, dispose: d.dispose };
  }
  scene.add(env.group);
  scene.background = env.background;
  scene.fog = env.fog;
  renderer.toneMappingExposure = env.exposure;

  // Two real fighters in guard at the round-start positions (or a custom gap).
  const gltf = await loadFighterAsset();
  const ids = [(q.get('a') ?? 'amara') as CharacterId, (q.get('b') ?? 'tunde') as CharacterId];
  const pos = [
    [offX, -gap / 2, 0],
    [offX, gap / 2, Math.PI],
  ];
  const headgear = q.get('hg') !== '0';
  ids.forEach((id, i) => {
    const inst = createCharacter(gltf, CHARACTERS[id], i ? 'hong' : 'chung', i ? 'red' : 'yellow', { headgear } as never);
    inst.group.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).castShadow = prof.shadows;
    });
    scene.add(inst.group);
    const anim = new FighterAnimator(inst.group, inst.model, inst.clips, 3 + i, { floorProbe: false } as never);
    anim.overridePose = GUARD;
    const f = new Fighter(0, CHARACTERS[id].stats);
    for (let k = 0; k < 4; k++) anim.update(f, 0, pos[i][0], pos[i][1], pos[i][2], 1 / 60);
  });

  const cam = new THREE.PerspectiveCamera(50, W / H, 0.1, 60);
  const [px, pz] = [offX, -gap / 2];
  const [ox, oz] = [offX, gap / 2];
  if (view === 'game') {
    const rig = new CameraRig();
    for (let k = 0; k < 200; k++) rig.update(cam, 1 / 60, px, pz, ox, oz, W, H);
  } else if (view === 'broadcast' || view === 'side' || view === 'close' || view === 'ko') {
    // Replay presets, same formulas and limits as replay/player.ts.
    const mx = (px + ox) / 2;
    const mz = (pz + oz) / 2;
    const d = Math.hypot(ox - px, oz - pz);
    const ax = (ox - px) / d;
    const az = (oz - pz) / d;
    const nx = az * side;
    const nz = -ax * side;
    let dist = 0;
    let y = 0;
    let ty = 0;
    let fov = 0;
    if (view === 'broadcast') [dist, y, ty, fov] = [4.4 + d * 0.7, 2.35, 0.95, 42];
    else if (view === 'side') [dist, y, ty, fov] = [3.4 + d * 0.55, 1.2, 1.0, 38];
    else if (view === 'close') [dist, y, ty, fov] = [2.3 + d * 0.4, 1.45, 1.12, 34];
    else [dist, y, ty, fov] = [2.6, 0.45, 0.55, 46]; // knockdown / floor-level study
    const hHalf = Math.atan(Math.tan(THREE.MathUtils.degToRad(fov) / 2) * Math.max(0.3, W / H));
    const span = d / 2 + (view === 'close' ? 0.55 : 0.85);
    dist = Math.max(dist, span / Math.tan(hHalf));
    let cx = mx + nx * dist;
    let cz = mz + nz * dist;
    const ROOM = 5.9;
    const over = Math.max(Math.abs(cx), Math.abs(cz)) / ROOM;
    if (over > 1) {
      const k = Math.max(0.45, (ROOM - Math.max(Math.abs(mx), Math.abs(mz))) / (Math.max(Math.abs(cx), Math.abs(cz)) - Math.max(Math.abs(mx), Math.abs(mz)) || 1));
      cx = mx + (cx - mx) * Math.min(1, k);
      cz = mz + (cz - mz) * Math.min(1, k);
    }
    const actual = Math.hypot(cx - mx, cz - mz);
    if (actual < dist - 1e-3) {
      const needH = Math.atan(span / actual);
      fov = Math.min(75, Math.max(fov, THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(needH) / Math.max(0.3, W / H)))));
    }
    cam.fov = fov;
    cam.position.set(cx, Math.min(3.5, y), cz);
    cam.lookAt(mx, ty, mz);
  } else if (view === 'plan') {
    const s = Number(q.get('span') ?? 30);
    const o = new THREE.OrthographicCamera((-s / 2) * (W / H), (s / 2) * (W / H), s / 2, -s / 2, 0.1, 200);
    o.position.set(0, 60, 0);
    o.up.set(0, 0, -1);
    o.lookAt(0, 0, 0);
    // Hide roofs/ceilings for the plan: anything above 4.6 m that faces down.
    env.group.traverse((x) => {
      const m = x as THREE.Mesh;
      if (m.isMesh && (m.material as THREE.MeshBasicMaterial).side === THREE.BackSide && m.position.y < 20 && !(m.geometry as THREE.BufferGeometry).boundingSphere) m.visible = (m.geometry.type !== 'SphereGeometry' && m.geometry.type !== 'CylinderGeometry');
    });
    // Section cut: everything above the cut height is removed (roofs, trusses, lights).
    renderer.clippingPlanes = [new THREE.Plane(new THREE.Vector3(0, -1, 0), Number(q.get('cut') ?? 3))];
    scene.fog = null;
    renderer.render(scene, o);
    (window as unknown as { __labReady: boolean }).__labReady = true;
    return;
  } else {
    // Establishing shot: explicit camera from the query (cx,cy,cz → tx,ty,tz, fov).
    const n = (k: string, d: number) => Number(q.get(k) ?? d);
    cam.fov = n('fov', 40);
    cam.position.set(n('cx', -9), n('cy', 3.2), n('cz', -6));
    cam.lookAt(n('tx', 0), n('ty', 1.0), n('tz', 0));
  }
  cam.updateProjectionMatrix();
  renderer.render(scene, cam);
  const info = renderer.info.render;
  (window as unknown as { __info: unknown }).__info = { calls: info.calls, triangles: info.triangles };
  (window as unknown as { __labReady: boolean }).__labReady = true;
}
