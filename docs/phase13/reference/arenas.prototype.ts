// SCRATCH DESIGN PROTOTYPE (Phase 13 design lab). Not production code. Construction reference only.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { QualityProfile } from '../game/render/quality';

/**
 * Scratch (design concepts, not shipped): prototype builders for the three
 * new arenas. Same construction rules as Dojang.ts: procedural geometry,
 * vertex-coloured merged statics, instancing, small canvas textures.
 */
export interface ArenaHandle {
  group: THREE.Group;
  sun: THREE.DirectionalLight;
  background: THREE.Color | THREE.Texture;
  fog: THREE.Fog | null;
  exposure: number;
  dispose(): void;
}

type Geo = THREE.BufferGeometry;
const tmpC = new THREE.Color();
function paint(geo: Geo, color: string | THREE.Color) {
  const c = typeof color === 'string' ? tmpC.set(color) : color;
  const n = geo.getAttribute('position').count;
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(col, i * 3);
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  if (geo.getAttribute('uv')) geo.deleteAttribute('uv');
  if (geo.index) {
    const g2 = geo.toNonIndexed();
    geo.dispose();
    return g2;
  }
  return geo;
}
function box(w: number, h: number, d: number, x: number, y: number, z: number, color: string, ry = 0, rx = 0, rz = 0) {
  const g = new THREE.BoxGeometry(w, h, d);
  if (rx) g.rotateX(rx);
  if (rz) g.rotateZ(rz);
  if (ry) g.rotateY(ry);
  g.translate(x, y, z);
  return paint(g, color);
}
function cyl(rt: number, rb: number, h: number, x: number, y: number, z: number, color: string, seg = 8) {
  const g = new THREE.CylinderGeometry(rt, rb, h, seg);
  g.translate(x, y, z);
  return paint(g, color);
}
function merged(parts: Geo[], mat: THREE.Material) {
  const geo = mergeGeometries(parts)!;
  parts.forEach((p) => p.dispose());
  const m = new THREE.Mesh(geo, mat);
  m.receiveShadow = true;
  return m;
}
function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D, w: number, h: number) => void, repeat?: [number, number]) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!, w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  if (repeat) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(repeat[0], repeat[1]);
  }
  return t;
}
function rng(seed: number) {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647);
}
function mats(group: THREE.Group, field: [string, string], ring: string, opts: { tile?: number; gap?: number; h?: number } = {}) {
  const tiles = 10;
  const t = opts.tile ?? 1;
  const geo = new THREE.BoxGeometry(t - (opts.gap ?? 0.015), opts.h ?? 0.035, t - (opts.gap ?? 0.015));
  const mesh = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ roughness: 0.82 }), tiles * tiles);
  const m = new THREE.Matrix4();
  const a0 = new THREE.Color(field[0]);
  const a1 = new THREE.Color(field[1]);
  const r = new THREE.Color(ring);
  let i = 0;
  for (let a = 0; a < tiles; a++)
    for (let b = 0; b < tiles; b++) {
      m.makeTranslation(a - tiles / 2 + 0.5, (opts.h ?? 0.035) / 2, b - tiles / 2 + 0.5);
      mesh.setMatrixAt(i, m);
      const edge = a === 0 || b === 0 || a === tiles - 1 || b === tiles - 1;
      mesh.setColorAt(i, edge ? r : (a + b) % 2 ? a0 : a1);
      i++;
    }
  mesh.receiveShadow = true;
  group.add(mesh);
  return mesh;
}
function shadowSun(sun: THREE.DirectionalLight, q: QualityProfile, ext = 5.5) {
  if (!q.shadows) return;
  sun.castShadow = true;
  sun.shadow.mapSize.set(q.shadowMapSize, q.shadowMapSize);
  const sc = sun.shadow.camera;
  sc.left = -ext;
  sc.right = ext;
  sc.top = ext;
  sc.bottom = -ext;
  sc.near = 1;
  sc.far = 30;
  sun.shadow.bias = -0.0008;
  sun.shadow.normalBias = 0.02;
}
function done(group: THREE.Group, sun: THREE.DirectionalLight, background: THREE.Color | THREE.Texture, fog: THREE.Fog | null, exposure: number): ArenaHandle {
  return {
    group,
    sun,
    background,
    fog,
    exposure,
    dispose() {
      group.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.geometry) m.geometry.dispose();
      });
      group.removeFromParent();
    },
  };
}

/* ───────────────────────── Arena 02 · Championship Arena ───────────────────────── */

function bannerTex(g: CanvasRenderingContext2D, w: number, h: number) {
  g.fillStyle = '#15120f';
  g.fillRect(0, 0, w, h);
  g.fillStyle = '#c9a062';
  g.fillRect(0, h * 0.06, w, 4);
  g.fillRect(0, h * 0.94 - 4, w, 4);
  g.fillStyle = '#efe6d8';
  g.textAlign = 'center';
  g.font = `300 ${w * 0.2}px Hahmlet, Georgia, serif`;
  g.save();
  g.translate(w / 2, h * 0.5);
  g.rotate(-Math.PI / 2);
  g.fillText('THE DOJANG OPEN', 0, w * 0.07);
  g.restore();
  g.font = `400 ${w * 0.22}px Hahmlet, serif`;
  g.fillStyle = '#c9a062';
  g.fillText('도장', w / 2, h * 0.9);
}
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
  g.font = `600 ${h * 0.5}px "IBM Plex Sans", sans-serif`;
  g.fillText('0', w * 0.25, h * 0.62);
  g.fillText('0', w * 0.75, h * 0.62);
  g.font = `600 ${h * 0.13}px "IBM Plex Sans", sans-serif`;
  g.fillText('CHUNG', w * 0.25, h * 0.9);
  g.fillText('HONG', w * 0.75, h * 0.9);
}
function floorSports(g: CanvasRenderingContext2D, w: number, h: number) {
  g.fillStyle = '#26282c';
  g.fillRect(0, 0, w, h);
  const r = rng(11);
  for (let i = 0; i < 2600; i++) {
    g.fillStyle = `rgba(255,255,255,${r() * 0.035})`;
    g.fillRect(r() * w, r() * h, 2, 2);
  }
}

export function buildChampionship(q: QualityProfile): ArenaHandle {
  const group = new THREE.Group();
  const hi = q.tier !== 'low';
  // Floor: dark sports floor, wide.
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(48, 48), new THREE.MeshStandardMaterial({ map: canvasTex(256, 256, floorSports, [10, 10]), roughness: 0.6 }));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  group.add(floor);
  // Field of play: blue competition area, grey safety ring (the existing 10 m mat grid).
  mats(group, ['#1d3f78', '#1c3c73'], '#6b7079');
  // Apron: a slim black edge so the field reads as a platform from a distance.
  const parts: Geo[] = [];
  parts.push(box(10.6, 0.03, 0.3, 0, 0.015, 5.15, '#121315'), box(10.6, 0.03, 0.3, 0, 0.015, -5.15, '#121315'));
  parts.push(box(0.3, 0.03, 10.6, 5.15, 0.015, 0, '#121315'), box(0.3, 0.03, 10.6, -5.15, 0.015, 0, '#121315'));
  for (const sgn of [-1, 1]) parts.push(box(8.06, 0.004, 0.06, 0, 0.037, sgn * 4, '#e9ecef'), box(0.06, 0.004, 8.06, sgn * 4, 0.037, 0, '#e9ecef'));
  // Officials' table on the +x side; coaches' chairs at the corners.
  parts.push(box(4.2, 0.08, 0.8, 7.2, 0.76, 0, '#1b1d21', Math.PI / 2));
  parts.push(box(4.2, 0.72, 0.06, 6.82, 0.38, 0, '#c9a062', Math.PI / 2));
  for (let k = -1; k <= 1; k++) parts.push(box(0.45, 0.85, 0.45, 7.75, 0.42, k * 1.2, '#2b2d31'));
  for (const [x, z, c] of [
    [-6.9, -5.6, '#2d5fa8'],
    [-6.9, 5.6, '#b8322c'],
  ] as [number, number, string][]) {
    parts.push(box(0.5, 0.45, 0.5, x, 0.22, z, c), box(0.5, 0.5, 0.06, x - 0.22, 0.7, z, c));
  }
  // Stands: tiered concrete blocks on all four sides from 9.5 m out.
  const tiers = 9;
  for (let s = 0; s < 4; s++) {
    const ry = (s * Math.PI) / 2;
    for (let t = 0; t < tiers; t++) {
      const dist = 9.6 + t * 0.85;
      const y = 0.55 + t * 0.48;
      const len = 2 * dist + 1.2;
      const g = box(len, y * 2, 0.85, 0, 0, 0, t % 2 ? '#202226' : '#25272b');
      g.translate(0, 0, dist + 0.42);
      g.rotateY(ry);
      parts.push(g);
    }
    // Back wall and the band of light boxes along it.
    const back = box(52, 14, 0.4, 0, 7, 0, '#1c1e22');
    back.translate(0, 0, 18.2);
    back.rotateY(ry);
    parts.push(back);
    // Glass-fronted barrier between floor and stands.
    const bar = box(2 * 9.4, 1.0, 0.08, 0, 0.5, 0, '#4a4f57');
    bar.translate(0, 0, 9.4);
    bar.rotateY(ry);
    parts.push(bar);
  }
  // Stair aisles.
  for (let s = 0; s < 4; s++)
    for (const a of [-5, 5]) {
      const g = box(1.0, 0.06, 7.8, a, 0, 0, '#45484e');
      g.rotateX(-Math.atan(0.48 / 0.85));
      g.translate(0, 2.5, 13.4);
      g.rotateY((s * Math.PI) / 2);
      parts.push(g);
    }
  group.add(merged(parts, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 })));

  // Spectators: seat-sized blocks, instanced, colour-varied (reads as a crowd at distance, no animation).
  const r = rng(5);
  const crowdCols = ['#c9c2b4', '#5a6474', '#2d3440', '#8a3a33', '#b28b5e', '#3f5a7a', '#e6e0d4', '#6b7280', '#2a2a2a', '#9aa3ad'].map((c) => new THREE.Color(c));
  const seats: THREE.Matrix4[] = [];
  const cols: THREE.Color[] = [];
  const mm = new THREE.Matrix4();
  const occupancy = hi ? 0.62 : 0.4;
  for (let s = 0; s < 4; s++) {
    const ry = (s * Math.PI) / 2;
    for (let t = 1; t < tiers; t++) {
      const dist = 9.6 + t * 0.85 + 0.45;
      const y = 0.55 + t * 0.48 + 0.31;
      const half = dist + 0.2;
      for (let a = -half; a <= half; a += 0.5) {
        if (Math.abs(Math.abs(a) - 5) < 0.6) continue;
        if (r() > occupancy) continue;
        const v = new THREE.Vector3(a, y, dist - 0.05).applyAxisAngle(new THREE.Vector3(0, 1, 0), ry);
        const sc = 0.85 + r() * 0.3;
        mm.compose(v, new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), ry), new THREE.Vector3(sc, 0.9 + r() * 0.25, sc));
        seats.push(mm.clone());
        cols.push(crowdCols[Math.floor(r() * crowdCols.length)]);
      }
    }
  }
  const crowd = new THREE.InstancedMesh(new THREE.BoxGeometry(0.34, 0.5, 0.3), new THREE.MeshStandardMaterial({ roughness: 0.95 }), seats.length);
  seats.forEach((s, i) => {
    crowd.setMatrixAt(i, s);
    crowd.setColorAt(i, cols[i]);
  });
  group.add(crowd);
  // Heads: one small instanced sphere per spectator, sharing the body's placement.
  const heads = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.1, 0), new THREE.MeshStandardMaterial({ roughness: 0.9, flatShading: true }), seats.length);
  const skin = ['#5a3a28', '#8a5a3c', '#c49a76', '#3e2a1e', '#a8774f'].map((c) => new THREE.Color(c));
  const hp = new THREE.Vector3();
  const hq = new THREE.Quaternion();
  const hs = new THREE.Vector3();
  seats.forEach((m, i) => {
    m.decompose(hp, hq, hs);
    hp.y += 0.25 * hs.y + 0.1;
    heads.setMatrixAt(i, new THREE.Matrix4().compose(hp, hq, new THREE.Vector3(1, 1.1, 1)));
    heads.setColorAt(i, skin[i % skin.length]);
  });
  if (hi) group.add(heads);

  // Overhead truss with light banks; a dark roof far above.
  const roof = new THREE.Mesh(new THREE.PlaneGeometry(52, 52), new THREE.MeshBasicMaterial({ color: '#0b0c0e' }));
  roof.rotation.x = Math.PI / 2;
  roof.position.y = 14;
  group.add(roof);
  const tp: Geo[] = [];
  const TY = 7.4;
  for (const s of [-1, 1]) {
    tp.push(box(13, 0.35, 0.35, 0, TY, s * 6.3, '#2a2c30'));
    tp.push(box(0.35, 0.35, 13, s * 6.3, TY, 0, '#2a2c30'));
  }
  for (let k = -2; k <= 2; k++) tp.push(cyl(0.02, 0.02, 14 - TY, k * 3, TY + (14 - TY) / 2, 6.3, '#222'), cyl(0.02, 0.02, 14 - TY, k * 3, TY + (14 - TY) / 2, -6.3, '#222'));
  // Hanging four-sided scoreboard over the centre (static, no animation).
  tp.push(box(2.6, 0.12, 2.6, 0, 10.0, 0, '#111214'));
  group.add(merged(tp, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.3 })));
  const lamps = new THREE.InstancedMesh(new THREE.BoxGeometry(0.7, 0.12, 0.45), new THREE.MeshBasicMaterial({ color: '#f4f6ff' }), 16);
  let li = 0;
  for (const s of [-1, 1])
    for (let k = -1.5; k <= 1.5; k++) {
      mm.makeTranslation(k * 2.6, TY - 0.24, s * 6.3);
      lamps.setMatrixAt(li++, mm);
      mm.makeTranslation(s * 6.3, TY - 0.24, k * 2.6);
      lamps.setMatrixAt(li++, mm);
    }
  group.add(lamps);
  const sbMat = new THREE.MeshBasicMaterial({ map: canvasTex(512, 256, boardTex) });
  for (let s = 0; s < 4; s++) {
    const p = new THREE.Mesh(new THREE.PlaneGeometry(2.5, 1.25), sbMat);
    const ry = (s * Math.PI) / 2;
    p.position.set(Math.sin(ry) * 1.31, 10.7, Math.cos(ry) * 1.31);
    p.rotation.y = ry;
    group.add(p);
  }
  // Hanging banners (one material, instanced planes).
  const banMat = new THREE.MeshStandardMaterial({ map: canvasTex(160, 640, bannerTex), roughness: 0.9, side: THREE.DoubleSide });
  const banners = new THREE.InstancedMesh(new THREE.PlaneGeometry(1.6, 6.4), banMat, 12);
  let bi = 0;
  for (let s = 0; s < 4; s++) {
    const ry = (s * Math.PI) / 2;
    for (const a of [-9, 0, 9]) {
      const v = new THREE.Vector3(a, 9.2, 17.9).applyAxisAngle(new THREE.Vector3(0, 1, 0), ry);
      mm.compose(v, new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), ry + Math.PI), new THREE.Vector3(1, 1, 1));
      banners.setMatrixAt(bi++, mm);
    }
  }
  group.add(banners);
  // Lit ribbon band around the bowl (emissive strip, no animation).
  const ribbon = new THREE.Mesh(new THREE.CylinderGeometry(17.6, 17.6, 0.5, 4, 1, true), new THREE.MeshBasicMaterial({ color: '#c9a062', side: THREE.BackSide }));
  ribbon.rotation.y = Math.PI / 4;
  ribbon.scale.set(1.414 * 0.9, 1, 1.414 * 0.9);
  ribbon.position.y = 5.3;
  group.add(ribbon);

  // Lighting: a cool, high key over the field; dim bowl.
  const hemi = new THREE.HemisphereLight('#dfe6f2', '#2b2c30', 0.55);
  group.add(hemi);
  const sun = new THREE.DirectionalLight('#f6f7ff', 1.9);
  sun.position.set(2.5, 12, 1.5);
  group.add(sun, sun.target);
  shadowSun(sun, q);
  const fill = new THREE.DirectionalLight('#ffe9cf', 0.7);
  fill.position.set(-6, 5, -4);
  group.add(fill);
  const spot = new THREE.SpotLight('#ffffff', hi ? 22 : 12, 22, 0.62, 0.6, 1.4);
  spot.position.set(0, 13, 0);
  spot.target.position.set(0, 0, 0);
  group.add(spot, spot.target);
  return done(group, sun, new THREE.Color('#0d0e11'), new THREE.Fog('#101217', 12, 38), 0.9);
}

/* ───────────────────────── Arena 03 · Courtyard (Madang) ───────────────────────── */

function skyTex(g: CanvasRenderingContext2D, w: number, h: number) {
  const gr = g.createLinearGradient(0, 0, 0, h);
  gr.addColorStop(0, '#7fa3c4');
  gr.addColorStop(0.42, '#b9cfdc');
  gr.addColorStop(0.5, '#e7e2d3');
  gr.addColorStop(1, '#d9d2c0');
  g.fillStyle = gr;
  g.fillRect(0, 0, w, h);
}
function ridgeTex(layer: number) {
  return (g: CanvasRenderingContext2D, w: number, h: number) => {
    g.clearRect(0, 0, w, h);
    const r = rng(31 + layer * 7);
    const col = ['#8ea0a8', '#6f8679', '#4f6a55'][layer];
    g.fillStyle = col;
    g.beginPath();
    g.moveTo(0, h);
    let y = h * (0.35 + layer * 0.1);
    for (let x = 0; x <= w; x += 8) {
      y += (r() - 0.5) * (14 - layer * 3);
      y = Math.min(h * 0.8, Math.max(h * 0.12 + layer * h * 0.12, y + Math.sin(x / (90 + layer * 40)) * 2.2));
      g.lineTo(x, y);
    }
    g.lineTo(w, h);
    g.closePath();
    g.fill();
  };
}
function stoneTex(g: CanvasRenderingContext2D, w: number, h: number) {
  g.fillStyle = '#cbc2b0';
  g.fillRect(0, 0, w, h);
  const r = rng(3);
  for (let i = 0; i < 9000; i++) {
    const v = 160 + r() * 70;
    g.fillStyle = `rgba(${v},${v - 6},${v - 18},0.35)`;
    g.fillRect(r() * w, r() * h, 2, 2);
  }
}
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
/** A curved hanok roof: swept eaves, upturned corners. */
function hanokRoof(w: number, d: number, rise: number, color: string): Geo {
  const sx = 18;
  const sz = 10;
  const g = new THREE.PlaneGeometry(1, 1, sx, sz);
  const p = g.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const u = p.getX(i) * 2; // -1..1 along ridge
    const v = p.getY(i) * 2; // -1..1 front/back
    const av = Math.abs(v);
    const au = Math.abs(u);
    // Concave sweep down from the ridge, lifting at the eave corners.
    const y = rise * (1 - Math.pow(av, 0.72)) + Math.pow(au, 6) * Math.pow(av, 2) * rise * 0.38;
    p.setXYZ(i, (u * w) / 2, y, (v * d) / 2);
  }
  g.computeVertexNormals();
  const top = paint(g, color);
  const under = top.clone();
  under.translate(0, -0.06, 0);
  // Flip winding for the underside.
  const pos = under.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i += 3) {
    const ax = pos.getX(i), ay = pos.getY(i), az = pos.getZ(i);
    pos.setXYZ(i, pos.getX(i + 2), pos.getY(i + 2), pos.getZ(i + 2));
    pos.setXYZ(i + 2, ax, ay, az);
  }
  paint(under, '#5a3a24');
  under.computeVertexNormals();
  const ridge = box(w * 0.86, 0.22, 0.3, 0, rise + 0.08, 0, '#e8e2d6');
  return mergeGeometries([top, under, ridge])!;
}
function pine(x: number, z: number, s: number, ry: number, parts: Geo[], leaf: Geo[]) {
  // Korean red pine: leaning trunk, flat cloud-like canopy layers.
  const lean = 0.18;
  const t = new THREE.CylinderGeometry(0.09 * s, 0.16 * s, 4.2 * s, 6);
  t.translate(0, 2.1 * s, 0);
  t.rotateZ(lean);
  t.rotateY(ry);
  t.translate(x, 0, z);
  parts.push(paint(t, '#7a4a33'));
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
export function buildCourtyard(q: QualityProfile): ArenaHandle {
  const group = new THREE.Group();
  const hi = q.tier !== 'low';
  // Sky dome.
  const sky = new THREE.Mesh(new THREE.SphereGeometry(48, 24, 12), new THREE.MeshBasicMaterial({ map: canvasTex(16, 256, skyTex), side: THREE.BackSide, fog: false, depthWrite: false }));
  group.add(sky);
  // Ground: packed pale earth (madang).
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(90, 90), new THREE.MeshStandardMaterial({ map: canvasTex(256, 256, stoneTex, [24, 24]), roughness: 1 }));
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  group.add(ground);
  // Training surface: a flush wooden deck with an inlaid dark boundary.
  const deck = new THREE.Mesh(new THREE.BoxGeometry(10, 0.035, 10), new THREE.MeshStandardMaterial({ map: canvasTex(512, 256, deckTex, [1, 2]), roughness: 0.7 }));
  deck.position.y = 0.0175;
  deck.receiveShadow = true;
  group.add(deck);
  const parts: Geo[] = [];
  // Inlaid boundary band (4.0 m line) and the outer frame of the deck.
  for (const [w, d, x, z] of [
    [8.1, 0.1, 0, 4.0],
    [8.1, 0.1, 0, -4.0],
    [0.1, 8.1, 4.0, 0],
    [0.1, 8.1, -4.0, 0],
  ] as number[][])
    parts.push(box(w, 0.004, d, x, 0.037, z, '#4a2c19'));
  for (const s of [-1, 1]) parts.push(box(10.3, 0.06, 0.18, 0, 0.03, s * 5.08, '#3a2414'), box(0.18, 0.06, 10.3, s * 5.08, 0.03, 0, '#3a2414'));
  // Granite edge stones around the deck.
  for (const s of [-1, 1]) parts.push(box(11.4, 0.05, 0.4, 0, 0.025, s * 5.45, '#a9a294'), box(0.4, 0.05, 11.4, s * 5.45, 0.025, 0, '#a9a294'));
  // Pavilion (jeongja) on the far -z side: stone plinth, columns, curved roof.
  const PZ = -10.2;
  parts.push(box(7.6, 0.6, 4.6, 0, 0.3, PZ, '#b3ab9c'));
  parts.push(box(7.2, 0.12, 4.2, 0, 0.66, PZ, '#7a5234'));
  for (const sx of [-3.2, -1.07, 1.07, 3.2]) for (const sz of [-1.8, 1.8]) parts.push(cyl(0.13, 0.15, 2.6, sx, 2.0, PZ + sz, '#6b3f26', 10));
  parts.push(box(7.0, 0.26, 0.26, 0, 3.3, PZ + 1.8, '#5a3420'), box(7.0, 0.26, 0.26, 0, 3.3, PZ - 1.8, '#5a3420'));
  // Dancheong band under the eaves (simplified to colour bands).
  parts.push(box(7.0, 0.16, 0.05, 0, 3.12, PZ + 1.94, '#1f6b4f'), box(7.0, 0.05, 0.06, 0, 3.02, PZ + 1.95, '#b8322c'));
  // Railings.
  for (const sx of [-2.1, 0, 2.1]) parts.push(box(1.8, 0.06, 0.08, sx, 1.22, PZ + 1.8, '#5a3420'));
  // Steps.
  for (let k = 0; k < 3; k++) parts.push(box(1.6, 0.2, 0.35, 0, 0.1 + k * 0.2, PZ + 2.55 - k * 0.3, '#a59e90'));
  // Stone walls (dam) with tiled caps around the courtyard; gate gap on +z.
  const WD = 12.5;
  const wall = (w: number, x: number, z: number, ry: number) => {
    parts.push(box(w, 1.7, 0.5, x, 0.85, z, '#cbbfa8', ry));
    parts.push(box(w, 0.2, 0.5, x, 0.1, z, '#7d7466', ry));
    parts.push(box(w + 0.1, 0.18, 0.9, x, 1.79, z, '#3b3d40', ry));
  };
  wall(25, 0, -WD - 4, 0);
  wall(29, -WD, 0, Math.PI / 2);
  // +x side: a roofed gallery (haengnang) instead of a plain wall.
  const GX = WD + 0.6;
  parts.push(box(2.6, 0.45, 26, GX, 0.22, 0, '#b3ab9c'));
  parts.push(box(2.4, 0.08, 25.6, GX, 0.5, 0, '#7a5234'));
  for (let z = -12; z <= 12; z += 2.4) {
    parts.push(cyl(0.11, 0.13, 2.4, GX - 1.05, 1.7, z, '#6b3f26', 8));
    parts.push(cyl(0.11, 0.13, 2.4, GX + 1.05, 1.7, z, '#6b3f26', 8));
  }
  parts.push(box(0.12, 2.0, 25.6, GX + 1.05, 1.5, 0, '#e9e1cf')); // back wall (hanji panels)
  for (let z = -10.8; z <= 10.8; z += 2.4) parts.push(box(0.04, 1.3, 1.6, GX + 0.98, 1.55, z, '#a07a52')); // lattice door frames
  parts.push(box(0.2, 0.2, 25.6, GX - 1.05, 2.9, 0, '#5a3420'), box(0.2, 0.2, 25.6, GX + 1.05, 2.9, 0, '#5a3420'));
  parts.push(box(0.05, 0.14, 25.6, GX - 1.12, 2.76, 0, '#1f6b4f'));
  wall(9.5, -7.8, WD + 1.5, 0);
  wall(9.5, 7.8, WD + 1.5, 0);
  // Gate (ilju-mun style): two posts and a small roof.
  for (const sx of [-1.6, 1.6]) parts.push(cyl(0.16, 0.18, 3.2, sx, 1.6, WD + 1.5, '#6b3f26', 10));
  parts.push(box(3.6, 0.3, 0.3, 0, 3.15, WD + 1.5, '#5a3420'));
  // Stone lanterns and a low bench.
  for (const [x, z] of [
    [-6.4, -6.6],
    [6.4, -6.6],
  ]) {
    parts.push(box(0.5, 0.2, 0.5, x, 0.1, z, '#9c968a'), box(0.22, 0.8, 0.22, x, 0.6, z, '#a8a296'), box(0.55, 0.4, 0.55, x, 1.2, z, '#a8a296'), box(0.75, 0.12, 0.75, x, 1.46, z, '#8e887d'));
  }
  parts.push(box(2.2, 0.08, 0.45, 8.2, 0.45, -2.5, '#7a5234', Math.PI / 2), box(0.4, 0.42, 0.4, 8.2, 0.21, -3.4, '#9c968a'), box(0.4, 0.42, 0.4, 8.2, 0.21, -1.6, '#9c968a'));
  // Training props by the pavilion: wooden kick post and a rack.
  parts.push(cyl(0.12, 0.12, 1.6, -8.4, 0.8, 3.2, '#6b4228'), box(0.32, 0.5, 0.18, -8.4, 1.15, 3.32, '#b8322c'));
  parts.push(box(1.4, 0.05, 0.08, 8.6, 1.2, 4.4, '#4a2c19', Math.PI / 2));
  for (let k = 0; k < 4; k++) parts.push(box(0.06, 0.28, 0.18, 8.62, 1.0, 3.9 + k * 0.32, k % 2 ? '#2d5fa8' : '#b8322c'));
  // Trees.
  const leaf: Geo[] = [];
  const trees: [number, number, number, number][] = [
    [-9.8, -6.5, 1.15, 0.4],
    [9.4, -7.8, 1.0, 2.6],
    [-10.2, 7.5, 1.25, 4.1],
    [9.8, 8.2, 1.1, 1.2],
    [-4.6, -14.6, 1.3, 2.1],
    [5.2, -14.8, 1.2, 5.3],
  ];
  (hi ? trees : trees.slice(0, 4)).forEach(([x, z, s, ry]) => pine(x, z, s, ry, parts, leaf));
  // Distant trees beyond the walls: simple dark masses.
  const rr = rng(8);
  for (let k = 0; k < (hi ? 26 : 14); k++) {
    const a = rr() * Math.PI * 2;
    const R = 19 + rr() * 9;
    const p = new THREE.IcosahedronGeometry(1, 0);
    const s = 1.0 + rr() * 1.0;
    p.scale(s * 1.4, s * 1.2, s * 1.4);
    p.translate(Math.cos(a) * R, 1.4 + s * 0.8, Math.sin(a) * R);
    leaf.push(paint(p, rr() > 0.5 ? '#3f5a40' : '#4d6b4a'));
  }
  group.add(merged(parts, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 })));
  group.add(merged(leaf, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, flatShading: true })));
  // Roofs: pavilion and wall caps share one dark tile material.
  const roofs: Geo[] = [];
  const r1 = hanokRoof(9.6, 6.4, 1.7, '#3b3d40');
  r1.translate(0, 3.45, PZ);
  roofs.push(r1);
  const r2 = hanokRoof(4.6, 1.8, 0.55, '#3b3d40');
  r2.translate(0, 3.3, WD + 1.5);
  roofs.push(r2);
  const r4 = hanokRoof(27, 3.8, 1.1, '#3b3d40');
  r4.rotateY(Math.PI / 2);
  r4.translate(GX, 3.0, 0);
  roofs.push(r4);
  // A second, larger hall roof seen over the far wall.
  const r3 = hanokRoof(16, 7, 2.6, '#34363a');
  r3.translate(-2, 5.4, -22);
  roofs.push(r3);
  roofs.push(box(14, 4.6, 5, -2, 2.3, -22, '#cfc5b3'));
  for (let k = -3; k <= 3; k++) roofs.push(cyl(0.18, 0.2, 4.6, -2 + k * 2.1, 2.3, -19.4, '#6b3f26', 8));
  group.add(merged(roofs, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, side: THREE.DoubleSide })));
  // Distant ridgelines: three layered cylinder cards (alpha), far beyond any camera.
  for (let l = 0; l < 3; l++) {
    const tex = canvasTex(2048, 256, ridgeTex(l));
    tex.wrapS = THREE.RepeatWrapping;
    const c = new THREE.Mesh(new THREE.CylinderGeometry(44 - l * 7, 44 - l * 7, 15 - l * 3, 40, 1, true), new THREE.MeshBasicMaterial({ map: tex, transparent: true, side: THREE.BackSide, fog: false, depthWrite: false }));
    c.position.y = 4.6 - l * 1.0;
    c.rotation.y = l * 1.3;
    c.renderOrder = -10 + l;
    group.add(c);
  }
  // Daylight: low morning sun, sky fill.
  const hemi = new THREE.HemisphereLight('#cfe0ef', '#8f846f', 1.0);
  group.add(hemi);
  const sun = new THREE.DirectionalLight('#ffe7c4', 3.0);
  sun.position.set(-7, 9, 5);
  group.add(sun, sun.target);
  shadowSun(sun, q, 7);
  return done(group, sun, new THREE.Color('#b9cfdc'), new THREE.Fog('#cfd8d8', 22, 52), 0.82);
}

/* ───────────────────────── Arena 04 · Community Gym ───────────────────────── */

function blockTex(g: CanvasRenderingContext2D, w: number, h: number) {
  g.fillStyle = '#d8d3c8';
  g.fillRect(0, 0, w, h);
  const rows = 8;
  const rh = h / rows;
  for (let r = 0; r < rows; r++) {
    const off = r % 2 ? w / 4 : 0;
    g.fillStyle = 'rgba(0,0,0,0.12)';
    g.fillRect(0, r * rh, w, 2);
    for (let x = -w / 4 + off; x < w; x += w / 2) g.fillRect(x, r * rh, 2, rh);
  }
}
function evaTex(g: CanvasRenderingContext2D, w: number, h: number) {
  // One interlocking puzzle tile (edge teeth suggested by a dashed border).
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
  g.stroke();
  g.beginPath();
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
function posterTex(kind: number) {
  return (g: CanvasRenderingContext2D, w: number, h: number) => {
    if (kind === 0) {
      // Tenets poster.
      g.fillStyle = '#f1ebdf';
      g.fillRect(0, 0, w, h);
      g.fillStyle = '#b8322c';
      g.fillRect(0, 0, w, h * 0.16);
      g.fillStyle = '#fff';
      g.font = `600 ${h * 0.07}px "IBM Plex Sans", sans-serif`;
      g.textAlign = 'center';
      g.fillText('TAEKWONDO TENETS', w / 2, h * 0.11);
      g.fillStyle = '#1a1714';
      g.font = `500 ${h * 0.06}px "IBM Plex Sans", sans-serif`;
      ['Courtesy', 'Integrity', 'Perseverance', 'Self-control', 'Indomitable spirit'].forEach((t, i) => g.fillText(t, w / 2, h * (0.3 + i * 0.13)));
    } else if (kind === 1) {
      // Class timetable.
      g.fillStyle = '#ffffff';
      g.fillRect(0, 0, w, h);
      g.fillStyle = '#1f3f6e';
      g.fillRect(0, 0, w, h * 0.18);
      g.fillStyle = '#fff';
      g.font = `600 ${h * 0.09}px "IBM Plex Sans", sans-serif`;
      g.fillText('CLASSES', w * 0.08, h * 0.12);
      g.fillStyle = '#c9c4ba';
      for (let r = 0; r < 6; r++) for (let c = 0; c < 5; c++) if ((r + c) % 3) g.fillRect(w * 0.06 + c * w * 0.18, h * 0.26 + r * h * 0.12, w * 0.15, h * 0.08);
    } else {
      // Belt display board.
      g.fillStyle = '#3a2a1f';
      g.fillRect(0, 0, w, h);
      const belts = ['#f2f2ee', '#e8c12c', '#e07a2c', '#2f8f3a', '#2d5fa8', '#7a3fa0', '#b8322c', '#8a5a2b', '#141414'];
      belts.forEach((c, i) => {
        g.fillStyle = c;
        g.fillRect(w * 0.08, h * (0.08 + i * 0.1), w * 0.84, h * 0.055);
      });
    }
  };
}
function mirrorTex(g: CanvasRenderingContext2D, w: number, h: number) {
  // A fake reflection: soft room tones and light streaks, no real-time mirror.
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
  const hi = q.tier !== 'low';
  const R = 7.2; // walls stay outside the camera's 6.6 m clamp
  const H = 4.5;
  // Floor: sealed concrete under green/grey EVA puzzle mats.
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(R * 2, R * 2), new THREE.MeshStandardMaterial({ color: '#8d8a83', roughness: 0.7 }));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  group.add(floor);
  const evaGeo = new THREE.BoxGeometry(1, 0.025, 1);
  const evaMat = new THREE.MeshStandardMaterial({ map: canvasTex(128, 128, evaTex), roughness: 0.9 });
  const tiles = 12;
  const eva = new THREE.InstancedMesh(evaGeo, evaMat, tiles * tiles);
  const mm = new THREE.Matrix4();
  const greyG = new THREE.Color('#9aa093');
  const green = new THREE.Color('#ffffff');
  let i = 0;
  for (let a = 0; a < tiles; a++)
    for (let b = 0; b < tiles; b++) {
      mm.makeTranslation(a - tiles / 2 + 0.5, 0.0125, b - tiles / 2 + 0.5);
      eva.setMatrixAt(i, mm);
      const edge = Math.max(Math.abs(a - tiles / 2 + 0.5), Math.abs(b - tiles / 2 + 0.5)) > 4.5;
      eva.setColorAt(i, edge ? greyG : green);
      i++;
    }
  eva.receiveShadow = true;
  group.add(eva);
  const parts: Geo[] = [];
  // Taped boundary square (white gaffer tape at 4.0 m) and a centre cross.
  for (const s of [-1, 1]) parts.push(box(8.05, 0.004, 0.05, 0, 0.027, s * 4, '#f2efe8'), box(0.05, 0.004, 8.05, s * 4, 0.027, 0, '#f2efe8'));
  parts.push(box(0.4, 0.004, 0.05, 0, 0.027, 0, '#f2efe8'), box(0.05, 0.004, 0.4, 0, 0.027, 0, '#f2efe8'));
  // Walls: painted block (texture below) with a coloured dado band.
  for (let s = 0; s < 4; s++) {
    const ry = (s * Math.PI) / 2;
    const place = (w: number, h: number, d: number, along: number, y: number, inset: number, color: string) => {
      const dist = R - inset;
      parts.push(box(w, h, d, Math.sin(ry) * dist + Math.cos(ry) * along, y, Math.cos(ry) * dist - Math.sin(ry) * along, color, ry));
    };
    place(R * 2, 1.0, 0.04, 0, 0.5, 0.03, '#2f5d8a'); // blue dado
    place(R * 2, 0.1, 0.06, 0, 0.05, 0.04, '#2a2a2a'); // skirting
    for (let p = -R + 2.4; p < R; p += 4.8) place(0.35, H, 0.3, p, H / 2, 0.15, '#cfc9bd'); // block pilasters
  }
  // Steel roof trusses and exposed duct.
  for (let k = -2; k <= 2; k++) {
    parts.push(box(R * 2, 0.18, 0.12, 0, H - 0.1, k * 2.8, '#5a5e63'));
    parts.push(box(R * 2, 0.08, 0.08, 0, H - 0.55, k * 2.8, '#5a5e63'));
    for (let x = -R + 1; x < R; x += 1.4) parts.push(box(0.05, 0.5, 0.05, x, H - 0.32, k * 2.8, '#5a5e63', 0, 0, 0.6));
  }
  // Exposed duct running along x.
  const duct = new THREE.CylinderGeometry(0.32, 0.32, R * 2, 12);
  duct.rotateZ(Math.PI / 2);
  duct.translate(0, H - 0.65, 3.8);
  parts.push(paint(duct, '#a7abb0'));
  // Equipment: shelves of hogu and helmets, paddle rack, freestanding bags, chairs, bench.
  const BZ = -R + 0.35; // back wall
  parts.push(box(2.4, 0.05, 0.45, -4.4, 0.55, BZ, '#6b4a2c'), box(2.4, 0.05, 0.45, -4.4, 1.15, BZ, '#6b4a2c'), box(2.4, 0.05, 0.45, -4.4, 1.75, BZ, '#6b4a2c'));
  for (const sx of [-5.58, -3.22]) parts.push(box(0.05, 1.8, 0.45, sx, 0.9, BZ, '#4a3220'));
  for (let k = 0; k < 4; k++) {
    parts.push(box(0.45, 0.32, 0.3, -5.15 + k * 0.55, 0.75, BZ + 0.02, k % 2 ? '#2d5fa8' : '#b8322c'));
    parts.push(box(0.3, 0.26, 0.28, -5.15 + k * 0.55, 1.31, BZ + 0.02, k % 2 ? '#b8322c' : '#2d5fa8'));
  }
  for (let k = 0; k < 6; k++) parts.push(box(0.3, 0.2, 0.25, -5.25 + k * 0.38, 1.88, BZ + 0.02, '#e8e2d4'));
  // Paddle rack.
  parts.push(box(2.2, 0.06, 0.08, 1.4, 1.62, BZ + 0.05, '#2a2a2a'));
  for (let k = 0; k < 7; k++) {
    const x = 0.5 + k * 0.3;
    parts.push(box(0.22, 0.34, 0.07, x, 1.36, BZ + 0.1, ['#b8322c', '#2d5fa8', '#e8c12c'][k % 3]), box(0.04, 0.16, 0.04, x, 1.6, BZ + 0.1, '#1c1c1c'));
  }
  // Freestanding bags (base + column) in the +x/-z corner.
  for (const [x, z] of [
    [6.6, -6.2],
    [6.6, -4.9],
  ]) {
    parts.push(cyl(0.38, 0.4, 0.5, x, 0.25, z, '#1c1c1c', 14), cyl(0.2, 0.22, 1.2, x, 1.1, z, '#2f2f2f', 12), cyl(0.22, 0.22, 0.12, x, 1.75, z, '#b8322c', 12));
  }
  // Plastic chairs and a bench along the -x wall.
  for (let k = 0; k < 4; k++) {
    const z = 1.4 + k * 0.62;
    parts.push(box(0.46, 0.05, 0.44, -R + 0.5, 0.45, z, '#2f5d8a'), box(0.05, 0.42, 0.44, -R + 0.28, 0.68, z, '#2f5d8a'), box(0.42, 0.44, 0.04, -R + 0.5, 0.22, z, '#333'));
  }
  parts.push(box(0.45, 0.06, 2.4, -R + 0.45, 0.45, -2.2, '#a0784e'), box(0.4, 0.42, 0.06, -R + 0.45, 0.22, -3.2, '#333'), box(0.4, 0.42, 0.06, -R + 0.45, 0.22, -1.2, '#333'));
  // Kit bags on the floor, a water cooler and a folded-mat stack.
  parts.push(box(0.6, 0.3, 0.32, -R + 0.9, 0.15, 4.3, '#1d2a3a'), box(0.5, 0.28, 0.3, -R + 0.8, 0.14, 5.0, '#3a1f1d'));
  parts.push(box(0.36, 1.0, 0.36, 6.6, 0.5, 5.6, '#e8e6e0'), cyl(0.15, 0.15, 0.42, 6.6, 1.21, 5.6, '#7fb1d6', 10));
  for (let k = 0; k < 5; k++) parts.push(box(1.0, 0.025, 1.0, 5.9, 0.0125 + k * 0.025, 3.6, k % 2 ? '#5f6d55' : '#9aa093'));
  // Reception counter by the door on +z.
  parts.push(box(2.0, 1.05, 0.55, 4.6, 0.52, R - 0.6, '#a0784e'), box(2.05, 0.05, 0.62, 4.6, 1.06, R - 0.6, '#ece6da'));
  // Door frame.
  parts.push(box(1.3, 2.3, 0.08, 2.4, 1.15, R - 0.06, '#3a4048'));
  group.add(merged(parts, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 })));
  // Block walls (one textured material).
  const wallMat = new THREE.MeshStandardMaterial({ map: canvasTex(256, 256, blockTex, [7, 2.2]), roughness: 0.9 });
  for (let s = 0; s < 4; s++) {
    const ry = (s * Math.PI) / 2;
    const w = new THREE.Mesh(new THREE.PlaneGeometry(R * 2, H), wallMat);
    w.position.set(Math.sin(ry) * R, H / 2, Math.cos(ry) * R);
    w.rotation.y = ry + Math.PI;
    w.receiveShadow = true;
    group.add(w);
  }
  const ceil = new THREE.Mesh(new THREE.PlaneGeometry(R * 2, R * 2), new THREE.MeshStandardMaterial({ color: '#c9c5bd', roughness: 1 }));
  ceil.rotation.x = Math.PI / 2;
  ceil.position.y = H;
  group.add(ceil);
  // Mirror wall on +x (fake reflection texture, glossy).
  const mirror = new THREE.Mesh(new THREE.PlaneGeometry(10, 2.1), new THREE.MeshStandardMaterial({ map: canvasTex(512, 128, mirrorTex), roughness: 0.15, metalness: 0.4 }));
  mirror.position.set(R - 0.05, 2.0, -0.4);
  mirror.rotation.y = -Math.PI / 2;
  group.add(mirror);
  // Clerestory windows (dusk blue) on -x, high up.
  const winMat = new THREE.MeshBasicMaterial({ color: '#8fb2d6' });
  const win = new THREE.InstancedMesh(new THREE.PlaneGeometry(1.8, 0.7), winMat, 4);
  for (let k = 0; k < 4; k++) {
    mm.compose(new THREE.Vector3(-R + 0.03, 3.55, -4.8 + k * 3.2), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2), new THREE.Vector3(1, 1, 1));
    win.setMatrixAt(k, mm);
  }
  group.add(win);
  // Posters (three textures on one atlas-like set of planes).
  const posters: [number, number, number, number, number, number][] = [
    [0, 1.3, 1.8, -1.2, 2.2, R - 0.04],
    [1, 1.0, 1.4, 0.6, 2.1, R - 0.04],
    [2, 1.1, 1.6, -3.4, 2.3, BZ - 0.3],
  ];
  for (const [k, w, h, x, y, z] of posters) {
    const p = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: canvasTex(256, Math.round((256 * h) / w), posterTex(k)), roughness: 0.9 }));
    p.position.set(x, y, z);
    p.rotation.y = z > 0 ? Math.PI : 0;
    group.add(p);
  }
  // Fluorescent strip lights (emissive, instanced).
  const strips = new THREE.InstancedMesh(new THREE.BoxGeometry(2.2, 0.06, 0.18), new THREE.MeshBasicMaterial({ color: '#fbf6ea' }), 9);
  let si = 0;
  for (const z of [-2.8, 0, 2.8]) for (const x of [-3.6, 0, 3.6]) {
    mm.makeTranslation(x, H - 0.12, z + 1.4);
    strips.setMatrixAt(si++, mm);
  }
  group.add(strips);
  // Lighting: even overhead, slightly warm; dusk cool fill from the windows.
  const hemi = new THREE.HemisphereLight('#fff6e8', '#6f6a60', 1.35);
  group.add(hemi);
  const sun = new THREE.DirectionalLight('#fff3e2', 2.0);
  sun.position.set(1.5, 9, 2.5);
  group.add(sun, sun.target);
  shadowSun(sun, q);
  const fill = new THREE.DirectionalLight('#a8c4e6', hi ? 0.55 : 0.4);
  fill.position.set(-6, 4, 1);
  group.add(fill);
  return done(group, sun, new THREE.Color('#1a1714'), null, 1.0);
}
