import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { QualityProfile } from '../quality';
import { box, canvasTex, cyl, disposeGroup, merged, rng, shadowSun, type Geo } from './kit';
import type { ArenaHandle } from './types';

/**
 * Arena 02 · Championship Arena (handoff §5.1): a dark competition bowl
 * with one bright pool of light on a square navy field. The field is the
 * same 10 m grid and 4.0 m boundary as the Dojang; the scale comes from
 * what surrounds it: officials' table, coach chairs, a 1 m barrier at
 * 9.4 m, nine tiers of seated (static) spectators, a truss with light
 * banks, a hanging scoreboard and a bowl wall 14 m high under a dark roof.
 */
const TIERS = 9;
const TRUSS_Y = 7.4;
const ROOF_Y = 14;
const UP = new THREE.Vector3(0, 1, 0);

const SANS = '"IBM Plex Sans", system-ui, sans-serif';
const SERIF = 'Hahmlet, Georgia, serif';

function floorTex(g: CanvasRenderingContext2D, w: number, h: number) {
  g.fillStyle = '#26282c';
  g.fillRect(0, 0, w, h);
  const r = rng(11);
  for (let i = 0; i < 2600; i++) {
    g.fillStyle = `rgba(255,255,255,${r() * 0.035})`;
    g.fillRect(r() * w, r() * h, 2, 2);
  }
}

/** Event banner (160 × 640): ink ground, brass rules, the event name and 도장. */
function bannerTex(g: CanvasRenderingContext2D, w: number, h: number) {
  g.fillStyle = '#15120f';
  g.fillRect(0, 0, w, h);
  g.fillStyle = '#c9a062';
  g.fillRect(0, h * 0.06, w, 4);
  g.fillRect(0, h * 0.94 - 4, w, 4);
  g.fillStyle = '#efe6d8';
  g.textAlign = 'center';
  g.font = `300 ${Math.round(w * 0.2)}px ${SERIF}`;
  g.save();
  g.translate(w / 2, h * 0.47);
  g.rotate(-Math.PI / 2);
  g.fillText('THE DOJANG OPEN', 0, w * 0.07);
  g.restore();
  g.font = `400 ${Math.round(w * 0.22)}px ${SERIF}`;
  g.fillStyle = '#c9a062';
  g.fillText('도장', w / 2, h * 0.9);
}

/** Static scoreboard face: corners, zeros and names. Never animated. */
function boardTex(g: CanvasRenderingContext2D, w: number, h: number) {
  g.fillStyle = '#0d0f12';
  g.fillRect(0, 0, w, h);
  g.fillStyle = '#2d5fa8';
  g.fillRect(0, 0, w / 2 - 4, h);
  g.fillStyle = '#b8322c';
  g.fillRect(w / 2 + 4, 0, w / 2 - 4, h);
  g.fillStyle = 'rgba(0,0,0,0.25)';
  g.fillRect(0, h * 0.72, w, h * 0.28);
  g.fillStyle = '#ffffff';
  g.textAlign = 'center';
  g.font = `600 ${Math.round(h * 0.5)}px ${SANS}`;
  g.fillText('0', w * 0.25, h * 0.62);
  g.fillText('0', w * 0.75, h * 0.62);
  g.font = `600 ${Math.round(h * 0.13)}px ${SANS}`;
  g.fillText('CHUNG', w * 0.25, h * 0.9);
  g.fillText('HONG', w * 0.75, h * 0.9);
}

/** Box geometry placed on side `s` of the square bowl: built facing +z at `dist`, then turned. */
function sideBox(s: number, w: number, h: number, d: number, along: number, y: number, dist: number, color: string): Geo {
  const g = box(w, h, d, along, y, dist, color);
  g.rotateY((s * Math.PI) / 2);
  return g;
}

export function buildChampionship(q: QualityProfile): ArenaHandle {
  const group = new THREE.Group();
  group.name = 'arena:championship';
  const low = q.tier === 'low';
  const m4 = new THREE.Matrix4();

  // Dark sports floor, 48 m.
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(48, 48), new THREE.MeshStandardMaterial({ map: canvasTex(256, 256, floorTex, [10, 10]), roughness: 0.6 }));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  group.add(floor);

  // Field of play: instanced 1 m tiles on the existing 10 × 10 grid; grey safety ring 4–5 m.
  const tiles = 10;
  const mats = new THREE.InstancedMesh(new THREE.BoxGeometry(0.985, 0.035, 0.985), new THREE.MeshStandardMaterial({ roughness: 0.82 }), tiles * tiles);
  const navy = new THREE.Color('#1d3f78');
  const navy2 = new THREE.Color('#1c3c73');
  const ring = new THREE.Color('#6b7079');
  let i = 0;
  for (let a = 0; a < tiles; a++)
    for (let b = 0; b < tiles; b++) {
      m4.makeTranslation(a - tiles / 2 + 0.5, 0.0175, b - tiles / 2 + 0.5);
      mats.setMatrixAt(i, m4);
      const edge = a === 0 || b === 0 || a === tiles - 1 || b === tiles - 1;
      mats.setColorAt(i, edge ? ring : (a + b) % 2 ? navy : navy2);
      i++;
    }
  mats.receiveShadow = true;
  group.add(mats);

  const parts: Geo[] = [];
  // Apron (0.3 m black edge at ±5.15 m) and the 6 cm boundary paint at 4.0 m.
  for (const s of [-1, 1]) {
    parts.push(box(10.6, 0.03, 0.3, 0, 0.015, s * 5.15, '#121315'), box(0.3, 0.03, 10.6, s * 5.15, 0.015, 0, '#121315'));
    parts.push(box(8.06, 0.004, 0.06, 0, 0.037, s * 4, '#e9ecef'), box(0.06, 0.004, 8.06, s * 4, 0.037, 0, '#e9ecef'));
  }
  // Officials' table on +x (x 6.8–7.6, 4.2 m long, 0.8 m high), brass front, three chairs behind.
  parts.push(box(0.8, 0.06, 4.2, 7.2, 0.77, 0, '#1b1d21'), box(0.04, 0.72, 4.2, 6.82, 0.38, 0, '#c9a062'), box(0.04, 0.72, 4.2, 7.58, 0.38, 0, '#1b1d21'));
  for (const z of [-2.05, 2.05]) parts.push(box(0.8, 0.74, 0.06, 7.2, 0.37, z, '#1b1d21'));
  for (let k = -1; k <= 1; k++) parts.push(box(0.45, 0.06, 0.45, 8.0, 0.46, k * 1.2, '#2b2d31'), box(0.06, 0.5, 0.45, 8.2, 0.74, k * 1.2, '#2b2d31'), box(0.4, 0.43, 0.4, 8.0, 0.215, k * 1.2, '#1b1d21'));
  // Coach chairs: Chung (blue) at −z, Hong (red) at +z.
  for (const [z, c] of [
    [-5.6, '#2d5fa8'],
    [5.6, '#b8322c'],
  ] as [number, string][]) {
    parts.push(box(0.5, 0.45, 0.5, -6.9, 0.225, z, c), box(0.06, 0.5, 0.5, -7.12, 0.7, z, c));
  }
  // Stands on all four sides: nine tiers from 9.6 m (0.85 m deep, 0.48 m rise), barrier at 9.4 m, bowl wall at 18.2 m.
  for (let s = 0; s < 4; s++) {
    for (let t = 0; t < TIERS; t++) {
      const dist = 9.6 + t * 0.85;
      const top = 0.55 + t * 0.48;
      parts.push(sideBox(s, 2 * dist + 1.7, top, 0.85, 0, top / 2, dist + 0.425, t % 2 ? '#202226' : '#25272b'));
    }
    const topTier = 0.55 + (TIERS - 1) * 0.48;
    const backRow = 9.6 + TIERS * 0.85;
    parts.push(sideBox(s, 2 * 18.2, topTier, 18.2 - backRow, 0, topTier / 2, (backRow + 18.2) / 2, '#1a1c20'));
    parts.push(sideBox(s, 2 * 18.2 + 0.4, ROOF_Y, 0.4, 0, ROOF_Y / 2, 18.4, '#1c1e22'));
    parts.push(sideBox(s, 2 * 9.44, 1.0, 0.08, 0, 0.5, 9.4, '#4a4f57'));
    parts.push(sideBox(s, 2 * 9.44, 0.05, 0.12, 0, 1.02, 9.4, '#6f7680'));
    // Aisles at ±5 m: tilted steps running up the tiers.
    for (const a of [-5, 5]) {
      const g = box(1.0, 0.06, 8.6, a, 0, 0, '#45484e');
      g.rotateX(-Math.atan(0.48 / 0.85));
      g.translate(0, 2.5, 13.43);
      g.rotateY((s * Math.PI) / 2);
      parts.push(g);
    }
  }
  group.add(merged(parts, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 }), 'championship:statics'));

  // Seated crowd: seeded occupancy on a 0.5 m pitch, aisles skipped. Bodies always; heads high/medium only.
  const r = rng(5);
  const clothes = ['#c9c2b4', '#5a6474', '#2d3440', '#8a3a33', '#b28b5e', '#3f5a7a', '#e6e0d4', '#6b7280', '#2a2a2a', '#9aa3ad'].map((c) => new THREE.Color(c));
  const skin = ['#5a3a28', '#8a5a3c', '#c49a76', '#3e2a1e', '#a8774f'].map((c) => new THREE.Color(c));
  const occupancy = low ? 0.4 : 0.62;
  const bodies: THREE.Matrix4[] = [];
  const bodyCol: THREE.Color[] = [];
  const pos = new THREE.Vector3();
  const rot = new THREE.Quaternion();
  const scl = new THREE.Vector3();
  for (let s = 0; s < 4; s++) {
    const ry = (s * Math.PI) / 2;
    rot.setFromAxisAngle(UP, ry + Math.PI);
    for (let t = 1; t < TIERS; t++) {
      const dist = 9.6 + t * 0.85 + 0.45;
      const y = 0.55 + t * 0.48 + 0.27;
      const half = dist - 0.2;
      for (let a = -half; a <= half; a += 0.5) {
        // Seeded draws happen for every seat so the low tier is a subset of the same crowd.
        const roll = r();
        const sw = r();
        const sh = r();
        const ci = Math.floor(r() * clothes.length);
        if (Math.abs(Math.abs(a) - 5) < 0.6 || roll > occupancy) continue;
        pos.set(a, y, dist).applyAxisAngle(UP, ry);
        const sc = 0.85 + sw * 0.3;
        scl.set(sc, 0.9 + sh * 0.25, sc);
        bodies.push(new THREE.Matrix4().compose(pos, rot, scl));
        bodyCol.push(clothes[ci]);
      }
    }
  }
  const crowd = new THREE.InstancedMesh(new THREE.BoxGeometry(0.34, 0.5, 0.3), new THREE.MeshStandardMaterial({ roughness: 0.95 }), bodies.length);
  bodies.forEach((m, k) => {
    crowd.setMatrixAt(k, m);
    crowd.setColorAt(k, bodyCol[k]);
  });
  crowd.name = 'championship:crowd';
  group.add(crowd);
  if (!low) {
    const heads = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.1, 0), new THREE.MeshStandardMaterial({ roughness: 0.9, flatShading: true }), bodies.length);
    const headScale = new THREE.Vector3(1, 1.1, 1);
    bodies.forEach((m, k) => {
      m.decompose(pos, rot, scl);
      pos.y += 0.25 * scl.y + 0.1;
      heads.setMatrixAt(k, m4.compose(pos, rot, headScale));
      heads.setColorAt(k, skin[k % skin.length]);
    });
    heads.name = 'championship:heads';
    group.add(heads);
  }

  // Dark roof plane at 14 m (unlit).
  const roof = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), new THREE.MeshBasicMaterial({ color: '#0b0c0e' }));
  roof.rotation.x = Math.PI / 2;
  roof.position.y = ROOF_Y;
  group.add(roof);

  // Truss square at ±6.3 m, 7.4 m high, hangers to the roof, and the scoreboard housing.
  const tp: Geo[] = [];
  for (const s of [-1, 1]) {
    tp.push(box(13, 0.35, 0.35, 0, TRUSS_Y, s * 6.3, '#2a2c30'), box(0.35, 0.35, 13, s * 6.3, TRUSS_Y, 0, '#2a2c30'));
    for (const t of [-1, 1]) tp.push(cyl(0.02, 0.02, ROOF_Y - TRUSS_Y, t * 6.3, (ROOF_Y + TRUSS_Y) / 2, s * 6.3, '#222222', 4));
  }
  tp.push(box(2.6, 1.3, 2.6, 0, 10.7, 0, '#111214'));
  for (const t of [-1, 1]) tp.push(cyl(0.02, 0.02, ROOF_Y - 11.35, t * 0.9, (ROOF_Y + 11.35) / 2, 0, '#222222', 4));
  group.add(merged(tp, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.3 }), 'championship:truss'));

  // 16 light banks (unlit, instanced).
  const lamps = new THREE.InstancedMesh(new THREE.BoxGeometry(0.7, 0.12, 0.45), new THREE.MeshBasicMaterial({ color: '#f4f6ff' }), 16);
  let li = 0;
  for (const s of [-1, 1])
    for (let k = -1.5; k <= 1.5; k++) {
      m4.makeTranslation(k * 2.6, TRUSS_Y - 0.24, s * 6.3);
      lamps.setMatrixAt(li++, m4);
      m4.makeTranslation(s * 6.3, TRUSS_Y - 0.24, k * 2.6);
      lamps.setMatrixAt(li++, m4);
    }
  group.add(lamps);

  // Four scoreboard faces: one static canvas, one merged mesh.
  const faces: Geo[] = [];
  for (let s = 0; s < 4; s++) {
    const p = new THREE.PlaneGeometry(2.5, 1.25);
    p.translate(0, 10.7, 1.31);
    p.rotateY((s * Math.PI) / 2);
    faces.push(p);
  }
  const board = new THREE.Mesh(mergeGeometries(faces)!, new THREE.MeshBasicMaterial({ map: canvasTex(512, 256, boardTex) }));
  for (const f of faces) f.dispose();
  group.add(board);

  // Event banners on the bowl walls at 9.2 m: 12 (4 on low), one instanced plane.
  const bannerSpots: [number, number][] = [];
  for (let s = 0; s < 4; s++) for (const a of low ? [0] : [-9, 0, 9]) bannerSpots.push([s, a]);
  const banners = new THREE.InstancedMesh(
    new THREE.PlaneGeometry(1.6, 6.4),
    new THREE.MeshStandardMaterial({ map: canvasTex(160, 640, bannerTex), roughness: 0.9 }),
    bannerSpots.length,
  );
  bannerSpots.forEach(([s, a], k) => {
    const ry = (s * Math.PI) / 2;
    pos.set(a, 9.2, 18.15).applyAxisAngle(UP, ry);
    rot.setFromAxisAngle(UP, ry + Math.PI);
    banners.setMatrixAt(k, m4.compose(pos, rot, scl.set(1, 1, 1)));
  });
  group.add(banners);

  // Ribbon band at 5.3 m around the bowl (unlit brass), just in front of the wall.
  const ribbon = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 0.5, 4, 1, true), new THREE.MeshBasicMaterial({ color: '#c9a062', side: THREE.BackSide }));
  ribbon.rotation.y = Math.PI / 4;
  ribbon.scale.set(18.1 * Math.SQRT2, 1, 18.1 * Math.SQRT2);
  ribbon.position.y = 5.3;
  group.add(ribbon);

  // Lighting: cool high key over the field, warm fill, and the pool spot; the bowl stays dim.
  group.add(new THREE.HemisphereLight('#dfe6f2', '#2b2c30', 0.55));
  const sun = new THREE.DirectionalLight('#f6f7ff', 1.9);
  sun.position.set(2.5, 12, 1.5);
  group.add(sun, sun.target);
  shadowSun(sun, q);
  const fill = new THREE.DirectionalLight('#ffe9cf', 0.7);
  fill.position.set(-6, 5, -4);
  group.add(fill);
  const spot = new THREE.SpotLight('#ffffff', low ? 12 : 22, 22, 0.62, 0.6, 1.4);
  spot.position.set(0, 13, 0);
  spot.target.position.set(0, 0, 0);
  group.add(spot, spot.target);

  return { group, sun, background: new THREE.Color('#0d0e11'), fog: new THREE.Fog('#101217', 12, 38), exposure: 0.9, dispose: () => disposeGroup(group) };
}
