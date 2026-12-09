import { CombatWorld } from '../../src/game/combat/CombatWorld';
import type { FighterStats } from '../../src/game/combat/Fighter';
import { type AttackKind, emptyIntent, type FighterIntent, type TargetHeight } from '../../src/game/input/actions';
import { ArcadeRules } from '../../src/game/rules/rules';

/**
 * A deterministic fingerprint of the original eight techniques: strike points
 * through every attack and a scripted two-fighter exchange (no AI). Phase 16
 * compares it with the values recorded on main before the new moves landed.
 */
const STATS: FighterStats = { speed: 1, power: 1, staminaRegen: 1, maxHealth: 100 };
const CORE: AttackKind[] = ['punch', 'front', 'round', 'side', 'back', 'leadFront', 'leadRound', 'leadSide'];
const r4 = (n: number) => Math.round(n * 1e4) / 1e4;

function world(gap: number) {
  const w = new CombatWorld(ArcadeRules, [STATS, STATS]);
  w.skipIntro = true;
  w.resetMatch();
  w.events.length = 0;
  const [a, b] = w.fighters;
  a.x = 0;
  a.z = 0;
  a.yaw = 0;
  b.x = 0.2;
  b.z = gap;
  b.yaw = Math.PI;
  return w;
}

export function coreFingerprint() {
  const strike: Record<string, number[][]> = {};
  for (const k of CORE) {
    for (const h of ['body', 'head'] as TargetHeight[]) {
      const w = world(1.0);
      const f = w.fighters[0];
      w.step([{ ...emptyIntent(), attack: k, height: h }, emptyIntent()]);
      strike[`${k}-${h}`] = [0, 0.25, 0.5, 0.75, 1].map((p) => f.strikePoint(p).map(r4));
    }
  }
  // Scripted exchange: both fighters cycle the eight techniques with footwork and guards.
  const w = world(1.3);
  const trace: (string | number)[][] = [];
  const intent = (side: number, t: number): FighterIntent => {
    const i = emptyIntent();
    const phase = (t + side * 17) % 60;
    if (phase === 0) {
      i.attack = CORE[Math.floor((t + side * 31) / 60) % CORE.length];
      i.height = ((t / 60) | 0) % 3 === side ? 'head' : 'body';
    } else if (phase > 40 && phase < 50) i.guard = true;
    else if (phase > 20 && phase < 30) i.moveZ = side ? 0.6 : -0.4;
    else if (phase > 30 && phase < 36) i.moveX = side ? -0.7 : 0.7;
    return i;
  };
  for (let t = 0; t < 1800; t++) {
    w.events.length = 0;
    w.step([intent(0, t), intent(1, t)]);
    for (const e of w.events) trace.push([t, e.type, ...('move' in e && e.move ? [e.move.id] : [])]);
    if (t % 30 === 0) for (const f of w.fighters) trace.push([t, f.state, r4(f.x), r4(f.z), r4(f.health), r4(f.stamina)]);
  }
  return { strike, trace, points: [...w.points] };
}
