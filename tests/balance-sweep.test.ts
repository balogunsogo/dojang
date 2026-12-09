/**
 * Six-fighter balance sweep: seeded headless AI-vs-AI matches over every
 * pairing of the roster, both corners, at Red belt and Black belt, under
 * Arcade and Competitive rules. Skipped unless SWEEP=1 (it takes about a
 * minute); writes a Markdown report to SWEEP_OUT (default: stdout).
 *
 *   SWEEP=1 SWEEP_OUT=sweep.md npx vitest run tests/balance-sweep.test.ts
 *
 * The report is a measurement, not a gate: there are no assertions on the
 * numbers. Results for Phase 16C are recorded in docs/PHASE_16.md.
 */
import { writeFileSync } from 'node:fs';
import { describe, it } from 'vitest';
import { AIController, type Difficulty } from '../src/game/ai/AIController';
import { CombatWorld } from '../src/game/combat/CombatWorld';
import { CHARACTERS, ROSTER } from '../src/game/render/characterFactory';
import { CompetitiveRules } from '../src/game/rules/competitive/CompetitiveRules';
import { ArcadeRules } from '../src/game/rules/rules';

const SEEDS = Number(process.env.SWEEP_SEEDS ?? 3);
const MAX_TICKS = 60 * 60 * 8;
const LOW_STAMINA = 15;

type MoveRow = { attacks: number; hits: number; scored: number; blocks: number; whiffs: number; value: number; tired: number };

function sweep(difficulty: Difficulty, mode: 'arcade' | 'competitive') {
  const moves: Record<string, MoveRow> = {};
  const row = (id: string) => (moves[id] ??= { attacks: 0, hits: 0, scored: 0, blocks: 0, whiffs: 0, value: 0, tired: 0 });
  const wins: Record<string, { won: number; played: number }> = {};
  for (const c of ROSTER) wins[c] = { won: 0, played: 0 };
  const reasons: Record<string, number> = {};
  let rounds = 0;
  let roundTicks = 0;
  let matches = 0;
  let draws = 0;
  let lowTicks = 0;
  let fighterTicks = 0;
  let turningHits = 0;
  let scoringHits = 0;
  for (let i = 0; i < ROSTER.length; i++)
    for (let j = i + 1; j < ROSTER.length; j++)
      for (let s = 1; s <= SEEDS; s++)
        for (const flip of [false, true]) {
          const ids = flip ? [ROSTER[j], ROSTER[i]] : [ROSTER[i], ROSTER[j]];
          const w = new CombatWorld(mode === 'arcade' ? ArcadeRules : new CompetitiveRules(), [CHARACTERS[ids[0]].stats, CHARACTERS[ids[1]].stats]);
          w.skipIntro = true;
          w.resetMatch();
          const seed = (i * 31 + j * 7 + s * 101) * (flip ? 3 : 1);
          const ai = [new AIController(difficulty, seed), new AIController(difficulty, seed + 977)];
          let roundStart = 0;
          for (let t = 0; t < MAX_TICKS && w.phase !== 'match-over'; t++) {
            w.events.length = 0;
            w.step([ai[0].think(w, w.fighters[0], w.fighters[1]), ai[1].think(w, w.fighters[1], w.fighters[0])]);
            if (w.phase === 'fight')
              for (const f of w.fighters) {
                fighterTicks++;
                if (f.stamina < LOW_STAMINA) lowTicks++;
              }
            for (const e of w.events) {
              if (e.type === 'attack') {
                const r = row(e.move.id);
                r.attacks++;
                if (w.fighters[e.fighter].attack?.tired) r.tired++;
              } else if (e.type === 'hit') {
                const r = row(e.move.id);
                r.hits++;
                const scored = mode === 'arcade' ? e.damage > 0 : e.valid !== false && e.points > 0;
                if (scored) r.scored++;
                r.value += mode === 'arcade' ? e.damage : e.points;
                if (mode === 'competitive' && scored) {
                  scoringHits++;
                  if (e.turning) turningHits++;
                }
              } else if (e.type === 'block') row(e.move.id).blocks++;
              else if (e.type === 'whiff') row(e.move.id).whiffs++;
              else if (e.type === 'round-start') roundStart = w.tick;
              else if (e.type === 'round-end') {
                rounds++;
                roundTicks += w.tick - roundStart;
                reasons[e.reason] = (reasons[e.reason] ?? 0) + 1;
              }
            }
          }
          matches++;
          wins[ids[0]].played++;
          wins[ids[1]].played++;
          if (w.matchWinner === null) draws++;
          else wins[ids[w.matchWinner]].won++;
        }
  return { moves, wins, reasons, rounds, roundTicks, matches, draws, lowTicks, fighterTicks, turningHits, scoringHits };
}

const pct = (a: number, b: number) => (b ? `${((100 * a) / b).toFixed(1)}%` : '—');

function report(label: string, r: ReturnType<typeof sweep>, mode: 'arcade' | 'competitive') {
  const out: string[] = [`### ${label}`, ''];
  const totalAttacks = Object.values(r.moves).reduce((a, m) => a + m.attacks, 0);
  out.push(
    `${r.matches} matches, ${r.rounds} rounds, ${r.draws} drawn matches. Mean round ${(r.roundTicks / Math.max(1, r.rounds) / 60).toFixed(1)} s. ` +
      `Round endings: ${Object.entries(r.reasons)
        .sort((a, b) => b[1] - a[1])
        .map(([k, v]) => `${k} ${pct(v, r.rounds)}`)
        .join(', ')}. Low stamina (< ${LOW_STAMINA}): ${pct(r.lowTicks, r.fighterTicks)} of fighter-ticks.` +
      (mode === 'competitive' ? ` Turning-kick bonus on ${pct(r.turningHits, r.scoringHits)} of scoring hits.` : ''),
    '',
  );
  out.push('| Fighter | Win rate |', '|---|---|');
  for (const c of ROSTER) out.push(`| ${c} | ${pct(r.wins[c].won, r.wins[c].played)} |`);
  out.push('');
  const unit = mode === 'arcade' ? 'damage' : 'points';
  out.push(`| Technique | Share of attacks | Hit | Blocked | Whiffed | Tired | ${unit} / attack |`, '|---|---|---|---|---|---|---|');
  for (const [id, m] of Object.entries(r.moves).sort((a, b) => b[1].attacks - a[1].attacks))
    out.push(`| ${id} | ${pct(m.attacks, totalAttacks)} | ${pct(m.hits, m.attacks)} | ${pct(m.blocks, m.attacks)} | ${pct(m.whiffs, m.attacks)} | ${pct(m.tired, m.attacks)} | ${(m.value / Math.max(1, m.attacks)).toFixed(2)} |`);
  out.push('');
  return out.join('\n');
}

describe.skipIf(!process.env.SWEEP)('six-fighter balance sweep', () => {
  it('runs', () => {
    const parts: string[] = [`Seeds per pairing and corner: ${SEEDS}.`, ''];
    for (const difficulty of ['normal', 'hard'] as const)
      for (const mode of ['arcade', 'competitive'] as const) parts.push(report(`${difficulty === 'hard' ? 'Black belt' : 'Red belt'} · ${mode}`, sweep(difficulty, mode), mode));
    const text = parts.join('\n');
    if (process.env.SWEEP_OUT) writeFileSync(process.env.SWEEP_OUT, text);
    else console.log(text);
  }, 600_000);
});
