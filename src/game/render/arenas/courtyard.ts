import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { QualityProfile } from '../quality';
import { box, canvasTex, cyl, disposeGroup, merged, paint, rng, shadowSun, type Geo } from './kit';
import type { ArenaHandle } from './types';

/**
 * Arena 03 · Courtyard (handoff §5.2): a walled training court (madang)
 * beside a small pavilion, under a morning sky. A flush cedar deck with an
 * inlaid 4.0 m boundary replaces the mats. Every side is finished: pavilion
 * (−z), roofed gallery (+x), gate (+z), wall and pines (−x). All geometry
 * lies within 48 m of centre (sky dome), so the 60 m far plane holds from
 * any camera position.
 */
const SKY_R = 48;
const PZ = -10.2; // pavilion centre
const WD = 12.5; // wall distance
const GX = WD + 0.6; // gallery centre (≈13.1 m)

function skyTex(g: CanvasRenderingContext2D, w: number, h: number) {
  const gr = g.createLinearGradient(0, 0, 0, h);
  gr.addColorStop(0, '#7fa3c4');
  gr.addColorStop(0.42, '#b9cfdc');
  gr.addColorStop(0.5, '#e7e2d3');
  gr.addColorStop(1, '#d9d2c0');
  g.fillStyle = gr;
  g.fillRect(0, 0, w, h);
}

/**
 * A distant ridgeline silhouette (alpha). 512 px wide and periodic, so it
 * repeats seamlessly around the card (the 512 px texture limit).
 */
function ridgeTex(layer: number) {
  return (g: CanvasRenderingContext2D, w: number, h: number) => {
    g.clearRect(0, 0, w, h);
    const r = rng(31 + layer * 7);
    const n = w / 4 + 1;
    const ys: number[] = [];
    let y = 0;
    for (let i = 0; i < n; i++) ys.push((y += (r() - 0.5) * (9 - layer * 2)));
    const drift = ys[n - 1] - ys[0];
    const base = h * (0.42 + layer * 0.1);
    g.fillStyle = ['#8ea0a8', '#6f8679', '#4f6a55'][layer];
    g.beginPath();
    g.moveTo(0, h);
    for (let i = 0; i < n; i++) {
      const t = i / (n - 1);
      const swell = Math.sin(t * Math.PI * 2 * (2 + layer)) * h * 0.06 + Math.sin(t * Math.PI * 2 * 5 + layer) * h * 0.025;
      const yy = base + (ys[i] - ys[0] - drift * t) + swell;
      g.lineTo(i * 4, Math.min(h * 0.85, Math.max(h * 0.1, yy)));
    }
    g.lineTo(w, h);
    g.closePath();
    g.fill();
  };
}

function earthTex(g: CanvasRenderingContext2D, w: number, h: number) {
  g.fillStyle = '#cbc2b0';
  g.fillRect(0, 0, w, h);
  const r = rng(3);
  for (let i = 0; i < 9000; i++) {
    const v = 160 + r() * 70;
    g.fillStyle = `rgba(${v},${v - 6},${v - 18},0.35)`;
    g.fillRect(r() * w, r() * h, 2, 2);
  }
}

/** 16 cedar boards with grain. */
function deckTex(g: CanvasRenderingContext2D, w: number, h: number) {
  const r = rng(19);
  const n = 16;
  const bw = w / n;
  for (let i = 0; i < n; i++) {
    const t = 150 + r() * 30;
    g.fillStyle = `rgb(${t + 18},${t - 14},${t - 52})`;
    g.fillRect(i * bw, 0, bw, h);
    for (let k = 0; k < 6; k++) {
      g.strokeStyle = `rgba(90,55,25,${0.06 + r() * 0.08})`;
      g.beginPath();
      const x = i * bw + r() * bw;
      g.moveTo(x, 0);
      g.bezierCurveTo(x + 3, h * 0.3, x - 3, h * 0.6, x, h);
      g.stroke();
    }
    g.fillStyle = 'rgba(50,28,12,0.5)';
    g.fillRect(i * bw, 0, 2, h);
  }
}

/**
 * A hanok roof from one displaced plane: a concave sweep down from the ridge
 * and lifted eave corners (handoff §5.4), a darker underside 6 cm below with
 * flipped winding, and a pale ridge.
 */
function hanokRoof(w: number, d: number, rise: number, color: string): Geo {
  const g = new THREE.PlaneGeometry(1, 1, 18, 10);
  const p = g.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const u = p.getX(i) * 2; // −1..1 along the ridge
    const v = p.getY(i) * 2; // −1..1 front to back
    const av = Math.abs(v);
    const au = Math.abs(u);
    const y = rise * (1 - Math.pow(av, 0.72)) + Math.pow(au, 6) * Math.pow(av, 2) * rise * 0.38;
    p.setXYZ(i, (u * w) / 2, y, (v * d) / 2);
  }
  g.computeVertexNormals();
  const top = paint(g, color);
  const under = top.clone();
  under.translate(0, -0.06, 0);
  const pos = under.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i += 3) {
    const ax = pos.getX(i);
    const ay = pos.getY(i);
    const az = pos.getZ(i);
    pos.setXYZ(i, pos.getX(i + 2), pos.getY(i + 2), pos.getZ(i + 2));
    pos.setXYZ(i + 2, ax, ay, az);
  }
  under.computeVertexNormals();
  paint(under, '#5a3a24');
  const ridge = box(w * 0.86, 0.22, 0.3, 0, rise + 0.08, 0, '#e8e2d6');
  const out = mergeGeometries([top, under, ridge])!;
  top.dispose();
  under.dispose();
  ridge.dispose();
  return out;
}

/** Korean red pine: a leaning six-sided trunk and four flattened canopy pads. */
function pine(x: number, z: number, s: number, ry: number, trunks: Geo[], leaf: Geo[]) {
  const lean = 0.18;
  const t = new THREE.CylinderGeometry(0.09 * s, 0.16 * s, 4.2 * s, 6);
  t.translate(0, 2.1 * s, 0);
  t.rotateZ(lean);
  t.rotateY(ry);
  t.translate(x, 0, z);
  trunks.push(paint(t, '#7a4a33'));
  const tip = new THREE.Vector3(-Math.sin(lean) * 4.2 * s, Math.cos(lean) * 4.2 * s, 0).applyAxisAngle(new THREE.Vector3(0, 1, 0), ry);
  const pads: [number, number, number, number][] = [
    [0, 0, 0, 1.25],
    [0.8, -0.7, 0.4, 0.95],
    [-0.9, -1.1, -0.3, 0.85],
    [0.3, -1.6, -0.8, 0.7],
  ];
  for (const [dx, dy, dz, r] of pads) {
    const p = new THREE.IcosahedronGeometry(1, 1);
    p.scale(r * 1.1 * s, r * 0.3 * s, r * 0.95 * s);
    p.translate(x + tip.x + dx * s, tip.y + dy * s, z + tip.z + dz * s);
    leaf.push(paint(p, dy < -1 ? '#3d5a3a' : '#466b43'));
  }
}

/** Pines between 9 and 15 m: the first four are kept on the low tier. */
const PINES: [number, number, number, number][] = [
  [-9.8, -6.5, 1.15, 0.4],
  [9.4, -7.8, 1.0, 2.6],
  [-10.2, 7.5, 1.25, 4.1],
  [9.8, 8.2, 1.1, 1.2],
  [-4.6, -14.6, 1.3, 2.1],
  [5.2, -14.8, 1.2, 5.3],
];

export function buildCourtyard(q: QualityProfile): ArenaHandle {
  const group = new THREE.Group();
  group.name = 'arena:courtyard';
  const low = q.tier === 'low';

  // Sky dome: ignores fog and never writes depth; drawn first.
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(SKY_R, 24, 12),
    new THREE.MeshBasicMaterial({ map: canvasTex(16, 256, skyTex), side: THREE.BackSide, fog: false, depthWrite: false }),
  );
  sky.renderOrder = -11;
  group.add(sky);

  // Packed earth: a disc inside the dome (nothing visible beyond 47 m).
  const ground = new THREE.Mesh(
    new THREE.CircleGeometry(SKY_R - 1, 48),
    new THREE.MeshStandardMaterial({ map: canvasTex(256, 256, earthTex, [24, 24]), roughness: 1 }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  group.add(ground);

  // Cedar deck, flush at 3.5 cm like the mats.
  const deck = new THREE.Mesh(new THREE.BoxGeometry(10, 0.035, 10), new THREE.MeshStandardMaterial({ map: canvasTex(512, 256, deckTex, [1, 2]), roughness: 0.7 }));
  deck.position.y = 0.0175;
  deck.receiveShadow = true;
  group.add(deck);

  const parts: Geo[] = [];
  // Boundary inlay at 4.0 m (10 cm), deck frame (18 cm) and granite edge stones at 5.45 m.
  for (const s of [-1, 1]) {
    parts.push(box(8.1, 0.004, 0.1, 0, 0.037, s * 4, '#4a2c19'), box(0.1, 0.004, 8.1, s * 4, 0.037, 0, '#4a2c19'));
    parts.push(box(10.36, 0.035, 0.18, 0, 0.0175, s * 5.09, '#3a2414'), box(0.18, 0.035, 10.36, s * 5.09, 0.0175, 0, '#3a2414'));
    parts.push(box(11.3, 0.05, 0.4, 0, 0.025, s * 5.45, '#a9a294'), box(0.4, 0.05, 11.3, s * 5.45, 0.025, 0, '#a9a294'));
  }

  // Pavilion (jeongja) on −z: plinth, floor, eight columns, beams, dancheong band, railing, steps.
  parts.push(box(7.6, 0.6, 4.6, 0, 0.3, PZ, '#b3ab9c'));
  parts.push(box(7.2, 0.12, 4.2, 0, 0.66, PZ, '#7a5234'));
  for (const sx of [-3.2, -1.07, 1.07, 3.2]) for (const sz of [-1.8, 1.8]) parts.push(cyl(0.13, 0.15, 2.6, sx, 2.0, PZ + sz, '#6b3f26', 10));
  parts.push(box(7.0, 0.26, 0.26, 0, 3.3, PZ + 1.8, '#5a3420'), box(7.0, 0.26, 0.26, 0, 3.3, PZ - 1.8, '#5a3420'));
  parts.push(box(0.26, 0.26, 3.6, -3.2, 3.3, PZ, '#5a3420'), box(0.26, 0.26, 3.6, 3.2, 3.3, PZ, '#5a3420'));
  parts.push(box(7.0, 0.16, 0.05, 0, 3.12, PZ + 1.94, '#1f6b4f'), box(7.0, 0.05, 0.06, 0, 3.02, PZ + 1.95, '#b8322c'));
  for (const sx of [-2.1, 2.1]) parts.push(box(1.8, 0.06, 0.08, sx, 1.22, PZ + 1.8, '#5a3420'), box(0.05, 0.5, 0.05, sx, 0.97, PZ + 1.8, '#5a3420'));
  for (let k = 0; k < 3; k++) parts.push(box(1.6, 0.2, 0.35, 0, 0.1 + k * 0.2, PZ + 2.55 - k * 0.3, '#a59e90'));

  // Plaster walls (dam) with a stone base and tile caps; 6 m gate gap on +z.
  const wall = (w: number, x: number, z: number, ry: number) => {
    parts.push(box(w, 1.7, 0.5, x, 0.85, z, '#cbbfa8', ry));
    parts.push(box(w + 0.02, 0.2, 0.52, x, 0.1, z, '#7d7466', ry));
    parts.push(box(w + 0.1, 0.18, 0.9, x, 1.79, z, '#3b3d40', ry));
  };
  wall(27.15, 0.825, -16.5, 0); // back: x −12.75..14.4
  wall(30.5, -WD, -1.25, Math.PI / 2); // −x: z −16.5..14
  wall(9.75, -7.875, WD + 1.5, 0); // front, left of the gate
  wall(11.4, 8.7, WD + 1.5, 0); // front, right of the gate
  // Behind the gallery, from its back wall to the back and front walls.
  wall(3.7, GX + 1.05, -14.65, Math.PI / 2);
  wall(1.2, GX + 1.05, 13.4, Math.PI / 2);

  // Roofed gallery (haengnang) on +x: plinth, floor, two post rows, hanji back wall, lattice frames, beams.
  parts.push(box(2.6, 0.45, 26, GX, 0.22, 0, '#b3ab9c'));
  parts.push(box(2.4, 0.08, 25.6, GX, 0.5, 0, '#7a5234'));
  for (let z = -12; z <= 12.01; z += 2.4) {
    parts.push(cyl(0.11, 0.13, 2.4, GX - 1.05, 1.7, z, '#6b3f26', 8));
    parts.push(cyl(0.11, 0.13, 2.4, GX + 1.05, 1.7, z, '#6b3f26', 8));
  }
  parts.push(box(0.12, 2.4, 25.6, GX + 1.05, 1.7, 0, '#e9e1cf'));
  for (let z = -10.8; z <= 10.81; z += 2.4) parts.push(box(0.04, 1.3, 1.6, GX + 0.98, 1.55, z, '#a07a52'), box(0.03, 0.04, 1.5, GX + 0.97, 1.55, z, '#a07a52'));
  parts.push(box(0.2, 0.2, 25.6, GX - 1.05, 2.9, 0, '#5a3420'), box(0.2, 0.2, 25.6, GX + 1.05, 2.9, 0, '#5a3420'));
  parts.push(box(0.05, 0.14, 25.6, GX - 1.12, 2.76, 0, '#1f6b4f'), box(0.05, 0.04, 25.6, GX - 1.13, 2.67, 0, '#b8322c'));
  // Gallery end walls.
  parts.push(box(2.6, 2.4, 0.3, GX, 1.2, -12.95, '#cbbfa8'), box(2.6, 2.4, 0.3, GX, 1.2, 12.95, '#cbbfa8'));

  // Gate (ilju-mun style) in the +z gap: two posts and a lintel; its small roof is with the roofs.
  for (const sx of [-1.6, 1.6]) parts.push(cyl(0.16, 0.18, 3.2, sx, 1.6, WD + 1.5, '#6b3f26', 10));
  parts.push(box(3.6, 0.3, 0.3, 0, 3.15, WD + 1.5, '#5a3420'), box(3.4, 0.1, 0.06, 0, 2.95, WD + 1.36, '#1f6b4f'));

  // Stone lanterns at (±6.4, −7.0): footprints beyond 6.4 m in z.
  for (const x of [-6.4, 6.4]) {
    const z = -7.0;
    parts.push(box(0.5, 0.2, 0.5, x, 0.1, z, '#9c968a'), box(0.22, 0.8, 0.22, x, 0.6, z, '#a8a296'), box(0.55, 0.4, 0.55, x, 1.2, z, '#a8a296'), box(0.75, 0.12, 0.75, x, 1.46, z, '#8e887d'));
  }
  // A low bench, a wooden kick post and a paddle rack.
  parts.push(box(2.2, 0.08, 0.45, 8.2, 0.45, -2.5, '#7a5234', Math.PI / 2), box(0.4, 0.42, 0.4, 8.2, 0.21, -3.4, '#9c968a'), box(0.4, 0.42, 0.4, 8.2, 0.21, -1.6, '#9c968a'));
  parts.push(cyl(0.12, 0.12, 1.6, -8.4, 0.8, 3.2, '#6b4228'), box(0.32, 0.5, 0.18, -8.4, 1.15, 3.32, '#b8322c'));
  parts.push(box(0.12, 1.3, 0.12, 8.62, 0.65, 3.7, '#4a2c19'), box(0.12, 1.3, 0.12, 8.62, 0.65, 5.1, '#4a2c19'), box(0.08, 0.05, 1.5, 8.62, 1.2, 4.4, '#4a2c19'));
  for (let k = 0; k < 4; k++) parts.push(box(0.06, 0.28, 0.18, 8.66, 1.0, 3.9 + k * 0.32, k % 2 ? '#2d5fa8' : '#b8322c'));

  // Pine trunks join the statics; canopies and distant masses share a flat-shaded material.
  const leaf: Geo[] = [];
  for (const [x, z, s, ry] of low ? PINES.slice(0, 4) : PINES) pine(x, z, s, ry, parts, leaf);
  // Distant tree masses at 19–28 m (the low tier keeps the first 14 of the same seeded set).
  const rr = rng(8);
  for (let k = 0, n = low ? 14 : 26; k < n; k++) {
    const a = rr() * Math.PI * 2;
    const r = 19 + rr() * 9;
    const p = new THREE.IcosahedronGeometry(1, 0);
    const s = 1.0 + rr() * 1.0;
    p.scale(s * 1.4, s * 1.2, s * 1.4);
    p.translate(Math.cos(a) * r, 1.4 + s * 0.8, Math.sin(a) * r);
    leaf.push(paint(p, rr() > 0.5 ? '#3f5a40' : '#4d6b4a'));
  }
  group.add(merged(parts, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 }), 'courtyard:statics'));
  group.add(merged(leaf, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, flatShading: true }), 'courtyard:trees'));

  // Roofs: pavilion, gate, gallery and the hall beyond the far wall share one double-sided material.
  const roofs: Geo[] = [];
  const pav = hanokRoof(9.6, 6.4, 1.7, '#3b3d40');
  pav.translate(0, 3.45, PZ);
  roofs.push(pav);
  const gate = hanokRoof(4.6, 1.8, 0.55, '#3b3d40');
  gate.translate(0, 3.3, WD + 1.5);
  roofs.push(gate);
  const gal = hanokRoof(27, 3.8, 1.1, '#3b3d40');
  gal.rotateY(Math.PI / 2);
  gal.translate(GX, 3.0, 0);
  roofs.push(gal);
  const hall = hanokRoof(16, 7, 2.6, '#34363a');
  hall.translate(-2, 5.4, -22);
  roofs.push(hall);
  roofs.push(box(14, 4.6, 5, -2, 2.3, -22, '#cfc5b3'));
  for (let k = -3; k <= 3; k++) roofs.push(cyl(0.18, 0.2, 4.6, -2 + k * 2.1, 2.3, -19.4, '#6b3f26', 8));
  group.add(merged(roofs, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, side: THREE.DoubleSide }), 'courtyard:roofs'));

  // Ridgelines at 44, 37 and 30 m: alpha silhouette cards that ignore fog and depth writes.
  for (let l = 0; l < 3; l++) {
    const tex = canvasTex(512, 128, ridgeTex(l));
    tex.wrapS = THREE.RepeatWrapping;
    tex.repeat.x = 3;
    const r = 44 - l * 7;
    const card = new THREE.Mesh(
      new THREE.CylinderGeometry(r, r, 15 - l * 3, 40, 1, true),
      new THREE.MeshBasicMaterial({ map: tex, transparent: true, side: THREE.BackSide, fog: false, depthWrite: false }),
    );
    card.position.y = 4.6 - l * 1.0;
    card.rotation.y = l * 1.3;
    card.renderOrder = -10 + l;
    group.add(card);
  }

  // Morning light: sky fill and a low, warm sun.
  group.add(new THREE.HemisphereLight('#cfe0ef', '#8f846f', 1.0));
  const sun = new THREE.DirectionalLight('#ffe7c4', 3.0);
  sun.position.set(-7, 9, 5);
  group.add(sun, sun.target);
  shadowSun(sun, q, 7);

  return { group, sun, background: new THREE.Color('#b9cfdc'), fog: new THREE.Fog('#cfd8d8', 22, 52), exposure: 0.82, dispose: () => disposeGroup(group) };
}
