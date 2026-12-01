import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { QualityProfile } from '../quality';

/**
 * Shared construction helpers for the Phase 13 arenas. Same rules as
 * Dojang.ts: procedural geometry built in world space with a vertex colour,
 * merged once per material; instancing for repeats; small canvas textures.
 */
export type Geo = THREE.BufferGeometry;

const tmpColor = new THREE.Color();

/** Paints a flat vertex colour and returns non-indexed geometry (so mixed sources merge cleanly). */
export function paint(geo: Geo, color: string): Geo {
  const c = tmpColor.set(color);
  const n = geo.getAttribute('position').count;
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(col, i * 3);
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  if (geo.getAttribute('uv')) geo.deleteAttribute('uv');
  if (geo.index) {
    const flat = geo.toNonIndexed();
    geo.dispose();
    return flat;
  }
  return geo;
}

/** A painted box in world space. Rotations apply X, then Z, then Y, before the translation. */
export function box(w: number, h: number, d: number, x: number, y: number, z: number, color: string, ry = 0, rx = 0, rz = 0): Geo {
  const g = new THREE.BoxGeometry(w, h, d);
  if (rx) g.rotateX(rx);
  if (rz) g.rotateZ(rz);
  if (ry) g.rotateY(ry);
  g.translate(x, y, z);
  return paint(g, color);
}

export function cyl(rt: number, rb: number, h: number, x: number, y: number, z: number, color: string, seg = 8): Geo {
  const g = new THREE.CylinderGeometry(rt, rb, h, seg);
  g.translate(x, y, z);
  return paint(g, color);
}

/** Merges painted parts into one static mesh (one draw call) and frees the parts. */
export function merged(parts: Geo[], mat: THREE.Material, name: string): THREE.Mesh {
  const geo = mergeGeometries(parts);
  if (!geo) throw new Error(`arena: could not merge ${name}`);
  for (const p of parts) p.dispose();
  const m = new THREE.Mesh(geo, mat);
  m.name = name;
  m.receiveShadow = true;
  return m;
}

/** A canvas texture, at most 512 px on its long side unless a wide alpha card needs more (see ridgelines). */
export function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D, w: number, h: number) => void, repeat?: [number, number]): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  if (g) draw(g, w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  if (repeat) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(repeat[0], repeat[1]);
  }
  return t;
}

/** Seeded generator (Park–Miller): arenas look the same every match. */
export function rng(seed: number): () => number {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

/** Configures the single shadowed key light (high and medium tiers). */
export function shadowSun(sun: THREE.DirectionalLight, q: QualityProfile, ext = 5.5) {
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

/** Places an object on side `s` (0..3) of a square, `dist` from centre, `along` the side. */
export function onSide(s: number, dist: number, along: number): [number, number, number] {
  const ry = (s * Math.PI) / 2;
  return [Math.sin(ry) * dist + Math.cos(ry) * along, Math.cos(ry) * dist - Math.sin(ry) * along, ry];
}

/**
 * Frees everything an arena group owns: geometries, materials, the textures
 * they reference and shadow maps. Shared resources are disposed once.
 */
export function disposeGroup(group: THREE.Group) {
  const geos = new Set<Geo>();
  const mats = new Set<THREE.Material>();
  const texs = new Set<THREE.Texture>();
  group.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (mesh.geometry) geos.add(mesh.geometry);
    const m = mesh.material;
    if (m) for (const mat of Array.isArray(m) ? m : [m]) mats.add(mat);
    const light = o as THREE.DirectionalLight;
    if (light.isLight && light.shadow) light.shadow.dispose();
  });
  for (const mat of mats) {
    for (const v of Object.values(mat)) if (v && (v as THREE.Texture).isTexture) texs.add(v as THREE.Texture);
    mat.dispose();
  }
  for (const g of geos) g.dispose();
  for (const t of texs) t.dispose();
  group.traverse((o) => {
    if ((o as THREE.InstancedMesh).isInstancedMesh) (o as THREE.InstancedMesh).dispose();
  });
  group.removeFromParent();
}
