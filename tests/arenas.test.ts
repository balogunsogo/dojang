import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { AIController } from '../src/game/ai/AIController';
import { checksum, snapshot, toJSON } from '../src/game/netplay/snapshot';
import type { MatchCfg } from '../src/game/netplay/NetClient';
import { PROFILES, type QualityTier } from '../src/game/render/quality';
import { ARENA_IDS, ARENAS, applyArena, buildArena, hostArena, toArenaId, type ArenaId } from '../src/game/render/arenas';
import { ReplayRecorder } from '../src/game/replay/recorder';
import { STAGE_OF, VENUE, venueFor } from '../src/game/tournament/tournament';

/**
 * A stand-in 2D canvas for node: every call and property returns a callable
 * proxy, so the arenas' texture painters run without a DOM.
 */
function fakeCtx(): unknown {
  const f: unknown = new Proxy(function () {}, { get: (_t, k) => (k === Symbol.toPrimitive ? () => 0 : f), apply: () => f, set: () => true });
  return f;
}
beforeAll(() => {
  const g = globalThis as unknown as Record<string, unknown>;
  g.document ??= { createElement: () => ({ width: 0, height: 0, style: {}, getContext: () => fakeCtx() }) };
  g.window ??= { devicePixelRatio: 1, addEventListener() {}, removeEventListener() {}, matchMedia: () => ({ matches: false }) };
});

/** Every vertex of every mesh in an arena, in world space (instances expanded). */
function* worldVertices(group: THREE.Group): Generator<[THREE.Vector3, string]> {
  group.updateMatrixWorld(true);
  const v = new THREE.Vector3();
  const im = new THREE.Matrix4();
  const m = new THREE.Matrix4();
  const meshes: THREE.Mesh[] = [];
  group.traverse((o) => (o as THREE.Mesh).isMesh && meshes.push(o as THREE.Mesh));
  for (const mesh of meshes) {
    const pos = mesh.geometry.getAttribute('position');
    const inst = (mesh as THREE.InstancedMesh).isInstancedMesh ? (mesh as THREE.InstancedMesh) : null;
    const n = inst ? inst.count : 1;
    for (let k = 0; k < n; k++) {
      if (inst) inst.getMatrixAt(k, im);
      else im.identity();
      m.multiplyMatrices(mesh.matrixWorld, im);
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i).applyMatrix4(m);
        yield [v, mesh.name || mesh.geometry.type];
      }
    }
  }
}

const NEW_ARENAS: ArenaId[] = ['championship', 'courtyard', 'gym'];
const TIERS: QualityTier[] = ['high', 'medium', 'low'];

describe('arena registry', () => {
  it('has the four arenas, the Dojang first', () => {
    expect(ARENA_IDS).toEqual(['dojang', 'championship', 'courtyard', 'gym']);
    expect(Object.keys(ARENAS).sort()).toEqual([...ARENA_IDS].sort());
  });

  it('buildArena falls back to the Dojang for unknown or missing ids', () => {
    for (const id of [undefined, null, '', 'octagon', 'DOJANG', 42 as unknown as string]) {
      const a = buildArena(id as string, PROFILES.low);
      expect(a.group.name).toBe('dojang');
      expect(a.exposure).toBe(1.05);
      a.dispose();
    }
    expect(toArenaId('courtyard')).toBe('courtyard');
    expect(toArenaId({})).toBe('dojang');
  });

  it("wraps the Dojang with today's background, fog and exposure", () => {
    const a = buildArena('dojang', PROFILES.high);
    expect(a.background.getHexString()).toBe('1a1510');
    expect(a.fog).toBeNull();
    expect(a.exposure).toBe(1.05);
    a.dispose();
  });

  it('applies and restores background, fog and exposure', () => {
    const scene = new THREE.Scene();
    const prevBg = new THREE.Color('#1a1510');
    scene.background = prevBg;
    const gl = { toneMappingExposure: 1.05 } as THREE.WebGLRenderer;
    const a = buildArena('championship', PROFILES.low);
    const restore = applyArena(scene, gl, a);
    expect((scene.background as THREE.Color).getHexString()).toBe('0d0e11');
    expect(scene.fog).toBe(a.fog);
    expect(gl.toneMappingExposure).toBe(0.9);
    restore();
    a.dispose();
    expect(scene.background).toBe(prevBg);
    expect(scene.fog).toBeNull();
    expect(gl.toneMappingExposure).toBe(1.05);
  });
});

describe.each(NEW_ARENAS)('%s', (id) => {
  it.each(TIERS)('builds and disposes on %s tier', (tier) => {
    const a = buildArena(id, PROFILES[tier]);
    expect(a.group.name).toBe(`arena:${id}`);
    expect(a.sun.castShadow).toBe(PROFILES[tier].shadows);
    if (PROFILES[tier].shadows) expect(a.sun.shadow.mapSize.x).toBe(PROFILES[tier].shadowMapSize);
    // Fog never reaches the fighters.
    if (a.fog) expect(a.fog.near).toBeGreaterThanOrEqual(12);
    const scene = new THREE.Scene();
    scene.add(a.group);
    a.dispose();
    expect(a.group.parent).toBeNull();
  });

  it('keeps every vertex within 50 m of centre (the 60 m far plane holds from any camera)', () => {
    const a = buildArena(id, PROFILES.high);
    let far = 0;
    for (const [v] of worldVertices(a.group)) far = Math.max(far, v.length());
    expect(far).toBeLessThanOrEqual(50);
    a.dispose();
  });

  it.each(TIERS)('keeps the mat grid and the keep-out band clear (%s)', (tier) => {
    const a = buildArena(id, PROFILES[tier]);
    const grid: string[] = [];
    const band: string[] = [];
    for (const [v, name] of worldVertices(a.group)) {
      // Over the 10 m grid: only the floor and its markings (≤ 5 cm), or overhead (≥ 4.15 m).
      if (Math.abs(v.x) < 5 && Math.abs(v.z) < 5 && v.y > 0.05 && v.y < 4.15) grid.push(`${name} ${v.toArray().map((n) => n.toFixed(2))}`);
      // Props stay beyond ±6.4 m (the 12.5 cm folded-mat stack in the gym is the one low exception).
      if (Math.abs(v.x) < 6.4 - 1e-6 && Math.abs(v.z) < 6.4 - 1e-6 && v.y > 0.13 && v.y < 4.15) band.push(`${name} ${v.toArray().map((n) => n.toFixed(2))}`);
    }
    expect(grid.slice(0, 5)).toEqual([]);
    expect(band.slice(0, 5)).toEqual([]);
    a.dispose();
  });

  it('is finished beyond the camera boxes: geometry on all four sides beyond 7 m and overhead', () => {
    const a = buildArena(id, PROFILES.low);
    const sides = { px: false, nx: false, pz: false, nz: false };
    let over = false;
    for (const [v] of worldVertices(a.group)) {
      if (v.y > 1.5) {
        if (v.x > 7 && Math.abs(v.z) < 6) sides.px = true;
        if (v.x < -7 && Math.abs(v.z) < 6) sides.nx = true;
        if (v.z > 7 && Math.abs(v.x) < 6) sides.pz = true;
        if (v.z < -7 && Math.abs(v.x) < 6) sides.nz = true;
      }
      if (v.y > 4.2 && Math.abs(v.x) < 2 && Math.abs(v.z) < 2) over = true;
    }
    expect(sides).toEqual({ px: true, nx: true, pz: true, nz: true });
    expect(over).toBe(true);
    a.dispose();
  });
});

describe('Championship low tier', () => {
  const crowd = (q: QualityTier) => {
    const a = buildArena('championship', PROFILES[q]);
    const find = (n: string) => a.group.getObjectByName(n) as THREE.InstancedMesh | undefined;
    const out = { bodies: find('championship:crowd')?.count ?? 0, heads: find('championship:heads')?.count ?? 0, spot: 0, banners: 0 };
    a.group.traverse((o) => {
      if ((o as THREE.SpotLight).isSpotLight) out.spot = (o as THREE.SpotLight).intensity;
      const im = o as THREE.InstancedMesh;
      if (im.isInstancedMesh && im.geometry.type === 'PlaneGeometry') out.banners = im.count;
    });
    a.dispose();
    return out;
  };
  it('high: about 1,000 seated spectators with heads, 12 banners, spot 22', () => {
    const h = crowd('high');
    expect(h.bodies).toBeGreaterThan(900);
    expect(h.bodies).toBeLessThan(1200);
    expect(h.heads).toBe(h.bodies);
    expect(h.banners).toBe(12);
    expect(h.spot).toBe(22);
  });
  it('low: 40% occupancy, no heads, 4 banners, spot 12', () => {
    const h = crowd('high');
    const l = crowd('low');
    expect(l.heads).toBe(0);
    expect(l.banners).toBe(4);
    expect(l.spot).toBe(12);
    expect(l.bodies / h.bodies).toBeGreaterThan(0.55);
    expect(l.bodies / h.bodies).toBeLessThan(0.75);
  });
});

describe('The Open travels', () => {
  it('venueFor: quarterfinal in the gym, semifinal in the Dojang, final in the Championship Arena', () => {
    expect(venueFor('qf')).toBe('gym');
    expect(venueFor('sf')).toBe('dojang');
    expect(venueFor('f')).toBe('championship');
    expect(VENUE).toEqual({ qf: 'gym', sf: 'dojang', f: 'championship' });
    // Every bout of a stage, including background bouts, maps to that stage's venue.
    expect(venueFor(STAGE_OF.qf2)).toBe('gym');
    expect(venueFor(STAGE_OF.sf2)).toBe('dojang');
  });
});

describe('settings migration', () => {
  it('an existing save without an arena loads unchanged and gets the Dojang', async () => {
    const { migrateSettings, DEFAULT_SETTINGS } = await import('../src/store/useGameStore');
    const old = { quality: 'low', volume: 0.3, compRoundSeconds: 120, menuScene: false };
    const s = migrateSettings(old);
    expect(s.arena).toBe('dojang');
    expect(s.quality).toBe('low');
    expect(s.volume).toBe(0.3);
    expect(s.compRoundSeconds).toBe(120);
    expect(DEFAULT_SETTINGS.arena).toBe('dojang');
    expect(migrateSettings({ ...old, arena: 'courtyard' }).arena).toBe('courtyard');
    expect(migrateSettings({ ...old, arena: 'moon-base' }).arena).toBe('dojang');
    expect(migrateSettings(null).arena).toBe('dojang');
  });
});

describe('online MatchCfg arena', () => {
  it("a guest plays the host's arena; an older host (no field) or an unknown id plays the Dojang", () => {
    const cfg = (arena?: unknown) => ({ mode: 'arcade', round: 90, ...(arena === undefined ? {} : { arena }) }) as MatchCfg;
    expect(hostArena(cfg('gym').arena)).toEqual({ id: 'gym', known: true });
    expect(hostArena(cfg().arena)).toEqual({ id: 'dojang', known: true });
    expect(hostArena(cfg('volcano').arena)).toEqual({ id: 'dojang', known: false });
    // The cfg survives a JSON round trip (the relay forwards it as is).
    expect(hostArena((JSON.parse(JSON.stringify(cfg('championship'))) as MatchCfg).arena).id).toBe('championship');
  });
});

describe('replay metadata', () => {
  const meta = { ids: ['jae', 'hana'] as [string, string], belts: ['white', 'red'] as [string, string], names: ['Jae', 'Ha-na'] as [string, string], me: 0 as const, mode: 'arcade' as const, online: false, couch: false };
  it('keeps the arena it was given; an old set without one plays in the Dojang', () => {
    expect(new ReplayRecorder({ ...meta, arena: 'gym' }).meta.arena).toBe('gym');
    const old = new ReplayRecorder(meta);
    expect(old.meta.arena).toBeUndefined();
    expect(toArenaId(old.meta.arena)).toBe('dojang');
  });
});

describe('arenas are cosmetic', () => {
  it('identical inputs give identical simulation state in every arena (real GameSession)', async () => {
    const { GameSession } = await import('../src/game/GameSession');
    const sums: Record<string, string[]> = {};
    for (const arena of [...ARENA_IDS, 'unknown-id' as ArenaId]) {
      const s = new GameSession({
        scene: new THREE.Scene(),
        camera: new THREE.PerspectiveCamera(),
        gl: {} as THREE.WebGLRenderer,
        input: {} as never,
        quality: PROFILES.low,
        difficulty: 'normal',
        aiEnabled: false,
        mode: 'competitive',
        roundSeconds: 60,
        characters: ['jae', 'hana'],
        arena,
        callbacks: { onHud() {}, onToast() {}, onPerf() {}, onPauseToggle() {} },
      });
      expect(s.arena).toBe(toArenaId(arena));
      expect(s.recorder.meta.arena).toBe(toArenaId(arena));
      // The arena is not part of the world: same rules, same fighters, same start.
      expect(Object.values(s.world).some((v) => v === arena)).toBe(false);
      const w = s.world;
      w.skipIntro = true;
      w.resetMatch();
      const ai = [new AIController('hard', 11), new AIController('normal', 29)];
      const out: string[] = [];
      for (let i = 0; i < 60 * 40; i++) {
        w.step([ai[0].think(w, w.fighters[0], w.fighters[1]), ai[1].think(w, w.fighters[1], w.fighters[0])]);
        w.events.length = 0;
        if (i % 300 === 299) out.push(String(checksum(snapshot(w))));
      }
      out.push(toJSON(snapshot(w)));
      sums[arena] = out;
      s.recorder.dispose();
    }
    const ref = sums.dojang;
    for (const k of Object.keys(sums)) expect(sums[k]).toEqual(ref);
  });

  it('the simulation, rules, AI and netcode never import the arenas', () => {
    const roots = ['src/game/combat', 'src/game/rules', 'src/game/ai', 'src/game/netplay', 'src/game/input', 'src/game/tournament/simulate.ts', 'src/game/tournament/headless.ts'];
    const files: string[] = [];
    const walk = (p: string) => (statSync(p).isDirectory() ? readdirSync(p).forEach((f) => walk(join(p, f))) : /\.tsx?$/.test(p) && files.push(p));
    roots.forEach(walk);
    expect(files.length).toBeGreaterThan(10);
    const offenders = files.filter((f) => {
      const src = readFileSync(f, 'utf8');
      // NetClient may carry the cosmetic id in MatchCfg as a type only.
      return /render\/arenas/.test(src) && !(f.endsWith('NetClient.ts') && /import type \{ ArenaId \}/.test(src) && !/import \{[^}]*\} from '\.\.\/render\/arenas/.test(src));
    });
    expect(offenders).toEqual([]);
  });
});
