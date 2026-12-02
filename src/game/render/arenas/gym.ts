import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { QualityProfile } from '../quality';
import { box, canvasTex, cyl, disposeGroup, merged, onSide, paint, rng, shadowSun, type Geo } from './kit';
import type { ArenaHandle } from './types';

/**
 * Arena 04 · Community Gym (handoff §5.3): a club gym after work. Painted
 * block walls at ±7.2 m, a 4.5 m ceiling, green and grey EVA puzzle mats
 * with a taped 4.0 m square, steel trusses, and kit along the walls.
 * Every prop footprint sits in the 6.4–7.2 m wall band (the folded mat
 * stack, 12.5 cm high, is the one exception).
 */
const R = 7.2;
const H = 4.5;
/** Pilaster positions along each wall (side 0 +z, 1 +x, 2 −z, 3 −x). */
const PILASTERS: number[][] = [[-4.8, 0], [], [-4.8, 0], [0]];

function blockTex(g: CanvasRenderingContext2D, w: number, h: number) {
  g.fillStyle = '#d8d3c8';
  g.fillRect(0, 0, w, h);
  const rows = 8;
  const rh = h / rows;
  g.fillStyle = 'rgba(0,0,0,0.12)';
  for (let r = 0; r < rows; r++) {
    const off = r % 2 ? w / 4 : 0;
    g.fillRect(0, r * rh, w, 2);
    for (let x = -w / 4 + off; x < w; x += w / 2) g.fillRect(x, r * rh, 2, rh);
  }
}

/** One interlocking puzzle tile: speckle, with teeth drawn on two edges. */
function evaTex(g: CanvasRenderingContext2D, w: number, h: number) {
  g.fillStyle = '#5f6d55';
  g.fillRect(0, 0, w, h);
  const r = rng(4);
  for (let i = 0; i < 1800; i++) {
    g.fillStyle = `rgba(0,0,0,${r() * 0.05})`;
    g.fillRect(r() * w, r() * h, 2, 2);
  }
  g.strokeStyle = 'rgba(20,24,18,0.55)';
  g.lineWidth = 3;
  const n = 6;
  const step = w / n;
  g.beginPath();
  for (let i = 0; i < n; i++) {
    const x = i * step;
    g.moveTo(x, 1);
    g.lineTo(x + step * 0.35, 1);
    g.lineTo(x + step * 0.35, 9);
    g.lineTo(x + step * 0.65, 9);
    g.lineTo(x + step * 0.65, 1);
    g.lineTo(x + step, 1);
  }
  for (let i = 0; i < n; i++) {
    const y = i * step;
    g.moveTo(1, y);
    g.lineTo(1, y + step * 0.35);
    g.lineTo(9, y + step * 0.35);
    g.lineTo(9, y + step * 0.65);
    g.lineTo(1, y + step * 0.65);
    g.lineTo(1, y + step);
  }
  g.stroke();
}

const SANS = '"IBM Plex Sans", system-ui, sans-serif';

function tenetsPoster(g: CanvasRenderingContext2D, w: number, h: number) {
  g.fillStyle = '#f1ebdf';
  g.fillRect(0, 0, w, h);
  g.fillStyle = '#b8322c';
  g.fillRect(0, 0, w, h * 0.16);
  g.textAlign = 'center';
  g.fillStyle = '#fff';
  g.font = `600 ${Math.round(h * 0.062)}px ${SANS}`;
  g.fillText('TAEKWONDO TENETS', w / 2, h * 0.105);
  g.fillStyle = '#1a1714';
  g.font = `500 ${Math.round(h * 0.06)}px ${SANS}`;
  ['Courtesy', 'Integrity', 'Perseverance', 'Self-control', 'Indomitable spirit'].forEach((t, i) => g.fillText(t, w / 2, h * (0.3 + i * 0.13)));
}

function timetablePoster(g: CanvasRenderingContext2D, w: number, h: number) {
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, w, h);
  g.fillStyle = '#1f3f6e';
  g.fillRect(0, 0, w, h * 0.18);
  g.fillStyle = '#fff';
  g.font = `600 ${Math.round(h * 0.09)}px ${SANS}`;
  g.fillText('CLASSES', w * 0.08, h * 0.12);
  g.fillStyle = '#c9c4ba';
  for (let r = 0; r < 6; r++) for (let c = 0; c < 5; c++) if ((r + c) % 3) g.fillRect(w * 0.06 + c * w * 0.18, h * 0.26 + r * h * 0.12, w * 0.15, h * 0.08);
}

function beltPoster(g: CanvasRenderingContext2D, w: number, h: number) {
  g.fillStyle = '#3a2a1f';
  g.fillRect(0, 0, w, h);
  ['#f2f2ee', '#e8c12c', '#e07a2c', '#2f8f3a', '#2d5fa8', '#7a3fa0', '#b8322c', '#8a5a2b', '#141414'].forEach((c, i) => {
    g.fillStyle = c;
    g.fillRect(w * 0.08, h * (0.08 + i * 0.1), w * 0.84, h * 0.055);
  });
}

/** A painted reflection: light top, darker floor band, slanted streaks, panel joints. No reflection pass. */
function mirrorTex(g: CanvasRenderingContext2D, w: number, h: number) {
  const gr = g.createLinearGradient(0, 0, 0, h);
  gr.addColorStop(0, '#9aa3a8');
  gr.addColorStop(0.55, '#6c767c');
  gr.addColorStop(0.56, '#59626a');
  gr.addColorStop(1, '#4a5258');
  g.fillStyle = gr;
  g.fillRect(0, 0, w, h);
  g.fillStyle = 'rgba(255,255,255,0.14)';
  for (const x of [0.12, 0.47, 0.81]) {
    g.save();
    g.translate(w * x, 0);
    g.transform(1, 0, -0.35, 1, 0, 0);
    g.fillRect(0, 0, w * 0.05, h);
    g.fillRect(w * 0.07, 0, w * 0.015, h);
    g.restore();
  }
  g.fillStyle = 'rgba(0,0,0,0.5)';
  for (let x = 0; x <= w; x += w / 4) g.fillRect(x - 2, 0, 4, h);
}

export function buildGym(q: QualityProfile): ArenaHandle {
  const group = new THREE.Group();
  group.name = 'arena:gym';
  const low = q.tier === 'low';
  const m4 = new THREE.Matrix4();

  // Sealed concrete beyond the mats.
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(R * 2, R * 2), new THREE.MeshStandardMaterial({ color: '#8d8a83', roughness: 0.7 }));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  group.add(floor);

  // 12 × 12 EVA puzzle tiles: green field to ±5 m, grey-tinted outer ring 5–6 m.
  const tiles = 12;
  const eva = new THREE.InstancedMesh(
    new THREE.BoxGeometry(1, 0.025, 1),
    new THREE.MeshStandardMaterial({ map: canvasTex(128, 128, evaTex), roughness: 0.9 }),
    tiles * tiles,
  );
  const ring = new THREE.Color('#9aa093');
  const field = new THREE.Color('#ffffff');
  let i = 0;
  for (let a = 0; a < tiles; a++)
    for (let b = 0; b < tiles; b++) {
      const x = a - tiles / 2 + 0.5;
      const z = b - tiles / 2 + 0.5;
      m4.makeTranslation(x, 0.0125, z);
      eva.setMatrixAt(i, m4);
      eva.setColorAt(i, Math.max(Math.abs(x), Math.abs(z)) > 4.5 ? ring : field);
      i++;
    }
  eva.receiveShadow = true;
  group.add(eva);

  const parts: Geo[] = [];
  // Floor tape: the 4.0 m boundary square and a 40 cm centre cross.
  for (const s of [-1, 1]) parts.push(box(8.05, 0.004, 0.05, 0, 0.027, s * 4, '#f2efe8'), box(0.05, 0.004, 8.05, s * 4, 0.027, 0, '#f2efe8'));
  parts.push(box(0.4, 0.004, 0.05, 0, 0.027, 0, '#f2efe8'), box(0.05, 0.004, 0.4, 0, 0.027, 0, '#f2efe8'));
  // Dado band, skirting and block pilasters on every wall.
  for (let s = 0; s < 4; s++) {
    const place = (w: number, h: number, d: number, along: number, y: number, inset: number, color: string) => {
      const [x, z, ry] = onSide(s, R - inset, along);
      parts.push(box(w, h, d, x, y, z, color, ry));
    };
    place(R * 2, 1.0, 0.04, 0, 0.5, 0.03, '#2f5d8a');
    place(R * 2, 0.1, 0.06, 0, 0.05, 0.04, '#2a2a2a');
    // Block pilasters on a 4.8 m pitch, left out where a prop or the mirror sits; corners always.
    for (const p of PILASTERS[s]) place(0.35, H, 0.3, p, H / 2, 0.15, '#cfc9bd');
    place(0.35, H, 0.35, R - 0.175, H / 2, 0.175, '#cfc9bd');
  }
  // Steel trusses every 2.8 m and an exposed duct, all at or above 4.18 m (as the Dojang's beams):
  // the gameplay camera can rise to its 4.2 m clamp.
  for (let k = -2; k <= 2; k++) {
    parts.push(box(R * 2, 0.16, 0.12, 0, H - 0.08, k * 2.8, '#5a5e63'));
    parts.push(box(R * 2, 0.07, 0.08, 0, H - 0.285, k * 2.8, '#5a5e63'));
    for (let x = -R + 1; x < R; x += 1.4) parts.push(box(0.04, 0.2, 0.04, x, H - 0.18, k * 2.8, '#5a5e63', 0, 0, 0.6));
  }
  const duct = new THREE.CylinderGeometry(0.15, 0.15, R * 2, 12);
  duct.rotateZ(Math.PI / 2);
  duct.translate(0, H - 0.17, 4.9);
  parts.push(paint(duct, '#a7abb0'));

  // Back wall (−z): hogu and helmet shelves, kicking-paddle rack.
  const BZ = -R + 0.35;
  for (const y of [0.55, 1.15, 1.75]) parts.push(box(2.4, 0.05, 0.45, -4.4, y, BZ, '#6b4a2c'));
  for (const sx of [-5.58, -3.22]) parts.push(box(0.05, 1.8, 0.45, sx, 0.9, BZ, '#4a3220'));
  for (let k = 0; k < 4; k++) {
    parts.push(box(0.45, 0.32, 0.3, -5.15 + k * 0.55, 0.75, BZ + 0.02, k % 2 ? '#2d5fa8' : '#b8322c'));
    parts.push(box(0.3, 0.26, 0.28, -5.15 + k * 0.55, 1.31, BZ + 0.02, k % 2 ? '#b8322c' : '#2d5fa8'));
  }
  for (let k = 0; k < 6; k++) parts.push(box(0.3, 0.2, 0.25, -5.25 + k * 0.38, 1.88, BZ + 0.02, '#e8e2d4'));
  parts.push(box(2.2, 0.06, 0.08, 1.5, 1.62, BZ + 0.05, '#2a2a2a'));
  for (let k = 0; k < 7; k++) {
    const x = 0.6 + k * 0.3;
    parts.push(box(0.22, 0.34, 0.07, x, 1.36, BZ + 0.1, ['#b8322c', '#2d5fa8', '#e8c12c'][k % 3]), box(0.04, 0.16, 0.04, x, 1.6, BZ + 0.1, '#1c1c1c'));
  }
  // Freestanding bags in the +x / −z corner (footprints beyond 6.4 m).
  for (const z of [-6.2, -4.9]) {
    parts.push(cyl(0.38, 0.38, 0.5, 6.82, 0.25, z, '#1c1c1c', 14), cyl(0.2, 0.22, 1.2, 6.82, 1.1, z, '#2f2f2f', 12), cyl(0.22, 0.22, 0.12, 6.82, 1.75, z, '#b8322c', 12));
  }
  // −x wall: plastic chairs, a bench and kit bags.
  for (let k = 0; k < 4; k++) {
    const z = 1.4 + k * 0.62;
    parts.push(box(0.46, 0.05, 0.44, -R + 0.5, 0.45, z, '#2f5d8a'), box(0.05, 0.42, 0.44, -R + 0.28, 0.68, z, '#2f5d8a'), box(0.42, 0.44, 0.04, -R + 0.5, 0.22, z, '#333333'));
  }
  parts.push(box(0.45, 0.06, 2.4, -R + 0.45, 0.45, -2.2, '#a0784e'), box(0.4, 0.42, 0.06, -R + 0.45, 0.22, -3.2, '#333333'), box(0.4, 0.42, 0.06, -R + 0.45, 0.22, -1.2, '#333333'));
  parts.push(box(0.32, 0.3, 0.6, -R + 0.45, 0.15, 4.3, '#1d2a3a'), box(0.3, 0.28, 0.5, -R + 0.45, 0.14, 5.0, '#3a1f1d'));
  // +x: water cooler, and the folded-mat stack (12.5 cm: the one object inside the band).
  parts.push(box(0.36, 1.0, 0.36, 6.75, 0.5, 5.6, '#e8e6e0'), cyl(0.15, 0.15, 0.42, 6.75, 1.21, 5.6, '#7fb1d6', 10));
  for (let k = 0; k < 5; k++) parts.push(box(1.0, 0.025, 1.0, 5.9, 0.0125 + k * 0.025, 3.6, k % 2 ? '#5f6d55' : '#9aa093'));
  // +z: reception counter and the door.
  parts.push(box(2.0, 1.05, 0.55, 4.6, 0.52, R - 0.45, '#a0784e'), box(2.05, 0.05, 0.62, 4.6, 1.06, R - 0.45, '#ece6da'));
  parts.push(box(1.3, 2.3, 0.08, 2.4, 1.15, R - 0.06, '#3a4048'), box(1.42, 0.08, 0.1, 2.4, 2.34, R - 0.07, '#2a2a2a'));
  group.add(merged(parts, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 }), 'gym:statics'));

  // Block walls: four planes merged into one textured mesh.
  const wallGeos: Geo[] = [];
  for (let s = 0; s < 4; s++) {
    const [x, z, ry] = onSide(s, R, 0);
    const p = new THREE.PlaneGeometry(R * 2, H);
    p.rotateY(ry + Math.PI);
    p.translate(x, H / 2, z);
    wallGeos.push(p);
  }
  const wallGeo = mergeGeometries(wallGeos)!;
  for (const g of wallGeos) g.dispose();
  const walls = new THREE.Mesh(wallGeo, new THREE.MeshStandardMaterial({ map: canvasTex(256, 256, blockTex, [7, 2.2]), roughness: 0.9 }));
  walls.receiveShadow = true;
  group.add(walls);

  const ceil = new THREE.Mesh(new THREE.PlaneGeometry(R * 2, R * 2), new THREE.MeshStandardMaterial({ color: '#c9c5bd', roughness: 1 }));
  ceil.rotation.x = Math.PI / 2;
  ceil.position.y = H;
  group.add(ceil);

  // Mirror wall on +x: painted reflection, glossy.
  const mirror = new THREE.Mesh(new THREE.PlaneGeometry(10, 2.1), new THREE.MeshStandardMaterial({ map: canvasTex(512, 128, mirrorTex), roughness: 0.15, metalness: 0.4 }));
  mirror.position.set(R - 0.05, 2.0, -0.4);
  mirror.rotation.y = -Math.PI / 2;
  group.add(mirror);

  // Clerestory windows (dusk blue, unlit) high on −x.
  const win = new THREE.InstancedMesh(new THREE.PlaneGeometry(1.8, 0.7), new THREE.MeshBasicMaterial({ color: '#8fb2d6' }), 4);
  const qy = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2);
  const one = new THREE.Vector3(1, 1, 1);
  for (let k = 0; k < 4; k++) {
    m4.compose(new THREE.Vector3(-R + 0.03, 3.55, -4.8 + k * 3.2), qy, one);
    win.setMatrixAt(k, m4);
  }
  group.add(win);

  // Posters: tenets and timetable on +z, belt board on −z above the shelves (256 px wide canvases).
  const posters: [typeof tenetsPoster, number, number, number, number, number][] = [
    [tenetsPoster, 1.3, 1.8, -1.2, 2.2, R - 0.04],
    [timetablePoster, 1.0, 1.4, 0.95, 2.1, R - 0.04],
    [beltPoster, 1.1, 1.6, -4.4, 2.9, -R + 0.04],
  ];
  for (const [draw, w, h, x, y, z] of posters) {
    const p = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: canvasTex(256, Math.round((256 * h) / w), draw), roughness: 0.9 }));
    p.position.set(x, y, z);
    p.rotation.y = z > 0 ? Math.PI : 0;
    group.add(p);
  }

  // Fluorescent strips (unlit, instanced).
  const strips = new THREE.InstancedMesh(new THREE.BoxGeometry(2.2, 0.06, 0.18), new THREE.MeshBasicMaterial({ color: '#fbf6ea' }), 9);
  let si = 0;
  for (const z of [-2.8, 0, 2.8])
    for (const x of [-3.6, 0, 3.6]) {
      m4.makeTranslation(x, H - 0.12, z + 1.4);
      strips.setMatrixAt(si++, m4);
    }
  group.add(strips);

  // Lighting: even, slightly warm overhead key; cool dusk fill from the windows.
  group.add(new THREE.HemisphereLight('#fff6e8', '#6f6a60', 1.35));
  const sun = new THREE.DirectionalLight('#fff3e2', 2.0);
  sun.position.set(1.5, 9, 2.5);
  group.add(sun, sun.target);
  shadowSun(sun, q);
  const fill = new THREE.DirectionalLight('#a8c4e6', low ? 0.4 : 0.55);
  fill.position.set(-6, 4, 1);
  group.add(fill);

  return { group, sun, background: new THREE.Color('#1a1714'), fog: null, exposure: 1.0, dispose: () => disposeGroup(group) };
}
