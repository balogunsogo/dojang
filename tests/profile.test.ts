import { describe, expect, it } from 'vitest';
import { ACHIEVEMENTS, achievedIds } from '../src/game/profile/achievements';
import { baselineFromV1, combinedBaseline, emptyStats, fold, isMeaningful, orderEvents } from '../src/game/profile/fold';
import { KEYS, ownerKeys } from '../src/game/profile/local';
import { MASTERY, masteryOf } from '../src/game/profile/mastery';
import { Profile } from '../src/game/profile/profile';
import type { ProgressEvent } from '../src/game/profile/types';
import { BELT_REQUIREMENTS, defaultProgress, type Progress, PROGRESS_KEY, recordMatch, recordTraining, type TrainingResult } from '../src/game/progress/progress';
import { emptySave, TOURNAMENT_KEY } from '../src/game/tournament/tournament';
import { MemKV } from './helpers/memkv';

const v1 = (): Progress => ({
  ...defaultProgress(),
  fighter: 'amara',
  belt: 'yellow',
  completed: ['practice', 'body10', 'head5'],
  records: { body10: { completions: 3, attempts: 5, bestAccuracy: 0.82, bestScore: 10, bestTime: 31.5, bestCombo: 4 } },
  landed: { round: 40, front: 12, side: 3, punch: 9 },
  matches: { played: 9, won: 6, wins: { easy: 4, normal: 2, hard: 0 }, friendWins: 0 },
});
const train = (activity: string, completed = true): TrainingResult => ({ activity, completed, attempts: 10, hits: 9, accuracy: 0.9, score: 9, time: 20, bestCombo: 3, landed: { round: 5 } });

function withV1(p = v1()) {
  const kv = new MemKV();
  kv.setItem(PROGRESS_KEY, JSON.stringify(p));
  kv.setItem(TOURNAMENT_KEY, JSON.stringify({ ...emptySave(), nextNumber: 3, totals: { entered: 2, titles: 1, best: 'champion' } }));
  return kv;
}
let t = Date.parse('2026-12-06T10:00:00Z');
const clock = () => new Date((t += 1000));

describe('legacy migration (v1 → baseline)', () => {
  it('creates one guest owner whose baseline is the v1 save; v1 keys stay byte-for-byte', () => {
    const kv = withV1();
    const before = [kv.getItem(PROGRESS_KEY), kv.getItem(TOURNAMENT_KEY)];
    const p = new Profile(kv, clock);
    expect(p.owner.owner).toMatch(/^guest:/);
    expect(p.baselines).toHaveLength(1);
    expect(p.baselines[0].installId).toBe(p.installId);
    expect(p.progress()).toEqual(v1());
    expect(p.tournament().totals).toEqual({ entered: 2, titles: 1, best: 'champion' });
    p.record('match.finished', { mode: 'arcade', vs: 'ai', difficulty: 'hard', won: true });
    expect([kv.getItem(PROGRESS_KEY), kv.getItem(TOURNAMENT_KEY)]).toEqual(before);
    expect(JSON.parse(kv.getItem(ownerKeys(p.owner.owner).events)!)).toHaveLength(p.events.length);
  });

  it('marks what the old save proves as earned before this update (no date)', () => {
    const p = new Profile(withV1(), clock);
    expect(p.view.earned['first-victory']).toBeNull();
    expect(p.view.earned['first-championship']).toBeNull();
    expect(p.view.earned['yellow-belt']).toBeNull();
    expect('first-knockout' in p.view.earned).toBe(false);
    expect(p.events.filter((e) => e.kind === 'achievement.earned')).toHaveLength(0);
  });

  it('runs once: a reload neither re-imports nor adds events', () => {
    const kv = withV1();
    const a = new Profile(kv, clock);
    a.record('training.finished', { result: train('alternate') });
    const b = new Profile(kv, clock);
    expect(b.owner).toEqual(a.owner);
    expect(b.baselines).toEqual(a.baselines);
    expect(b.events.map((e) => e.id)).toEqual(a.events.map((e) => e.id));
    expect(b.view).toEqual(a.view);
  });

  it('a new player without a v1 save starts empty, with no baseline', () => {
    const p = new Profile(new MemKV(), clock);
    expect(p.baselines).toEqual([]);
    expect(isMeaningful(p.view)).toBe(false);
    expect(p.progress().belt).toBe('white');
  });
});

describe('fold', () => {
  it('baseline + events equals the existing reducers applied in order', () => {
    const p = new Profile(withV1(), clock);
    p.record('match.finished', { mode: 'arcade', vs: 'ai', difficulty: 'normal', won: true });
    p.record('training.finished', { result: train('moving') });
    let expected = recordMatch(v1(), 'normal', true);
    expected = recordTraining(expected, train('moving'));
    expect(p.progress()).toEqual(expected);
  });

  it('the same event applied twice changes nothing (dedupe by id)', () => {
    const p = new Profile(withV1(), clock);
    const e = p.record('match.finished', { mode: 'arcade', vs: 'ai', difficulty: 'easy', won: true });
    const once = fold(p.baselines, p.events);
    const twice = fold(p.baselines, [...p.events, { ...e }, { ...e, acked: true }]);
    expect(twice).toEqual(once);
    expect(orderEvents([e, e, e])).toHaveLength(1);
  });

  it('is order-independent for the same set of events', () => {
    const p = new Profile(withV1(), clock);
    for (let i = 0; i < 4; i++) p.record('match.finished', { mode: 'arcade', vs: 'ai', difficulty: 'easy', won: i % 2 === 0 });
    p.record('training.finished', { result: train('alternate') });
    expect(fold(p.baselines, [...p.events].reverse())).toEqual(fold(p.baselines, p.events));
  });

  it('records match metrics into the new statistics only', () => {
    const p = new Profile(new MemKV(), clock);
    p.record('match.finished', { mode: 'arcade', vs: 'ai', difficulty: 'easy', won: true, metrics: { knockouts: 2, headKicks: 3, counters: 1, landed: { round: 4, punch: 2 } } });
    expect(p.view.stats).toEqual({ knockouts: 2, headKicks: 3, counters: 1, landed: { round: 4, punch: 2 } });
    expect(p.view.progress.landed).toEqual({});
  });

  it('a reset restarts belt, records, matches and new stats, and keeps the Open history', () => {
    const p = new Profile(withV1(), clock);
    p.record('match.finished', { mode: 'arcade', vs: 'ai', difficulty: 'easy', won: true, metrics: { knockouts: 1, headKicks: 0, counters: 0, landed: {} } });
    p.record('progress.reset', {});
    expect(p.progress()).toEqual({ ...defaultProgress(), fighter: 'amara' });
    expect(p.view.stats).toEqual(emptyStats());
    expect(p.tournament().totals.titles).toBe(1);
    expect(p.view.earned['first-championship']).toBeNull();
    expect('first-victory' in p.view.earned).toBe(false);
  });

  it('Open entered and finished events reproduce finishOpen’s totals', () => {
    const p = new Profile(new MemKV(), clock);
    const s0 = p.tournament();
    const rec = { number: 1, seed: 1, fighter: 'jae', difficulty: 'normal', roundSeconds: 90, seeds: ['hana', 'tunde'], bouts: {}, startedAt: '2026-12-06T09:00:00Z', result: 'champion', champion: 'jae', abandoned: false, finishedAt: '2026-12-06T09:30:00Z' } as never;
    p.commitTournament(s0, { ...s0, history: [rec], totals: { entered: 1, titles: 1, best: 'champion' } });
    expect(p.tournament().totals).toEqual({ entered: 1, titles: 1, best: 'champion' });
    expect(p.tournament().nextNumber).toBe(2);
    expect(p.view.earned['first-championship']).toMatch(/^2026/);
  });
});

describe('per-owner isolation', () => {
  it('signing into account B never exposes A’s data; returning to A restores it', () => {
    const kv = withV1();
    const p = new Profile(kv, clock);
    const guest = p.owner;
    p.record('match.finished', { mode: 'arcade', vs: 'ai', difficulty: 'easy', won: true });
    const guestView = p.view;
    p.switchTo({ owner: 'user:bbbb-1111', email: 'b@example.com', method: 'email' });
    expect(p.progress().matches.played).toBe(0);
    expect(p.baselines).toEqual([]);
    expect(p.events).toEqual([]);
    p.record('match.finished', { mode: 'arcade', vs: 'ai', difficulty: 'hard', won: false });
    p.switchTo({ owner: 'user:aaaa-2222', email: 'a@example.com', method: 'google' });
    expect(p.progress().matches.played).toBe(0);
    p.switchTo(guest);
    expect(p.view).toEqual(guestView);
    // Each owner's keys hold only its own events.
    const b = JSON.parse(kv.getItem(ownerKeys('user:bbbb-1111').events)!) as ProgressEvent[];
    expect(b).toHaveLength(1);
    expect(b[0].payload).toMatchObject({ difficulty: 'hard', won: false });
  });

  it('a later guest on the same device starts empty, with no baseline', () => {
    const kv = withV1();
    const p = new Profile(kv, clock);
    p.switchTo({ owner: 'guest:cccc-3333' });
    expect(p.baselines).toEqual([]);
    expect(isMeaningful(p.view)).toBe(false);
    // The install id and the device fighter stay; the v1 keys are untouched.
    expect(kv.getItem(KEYS.install)).toBe(JSON.stringify(p.installId));
    expect(p.progress().fighter).toBe('amara');
  });

  it('rejects malformed owner ids', () => {
    expect(() => ownerKeys('../user:x')).toThrow();
    expect(() => ownerKeys('admin')).toThrow();
  });
});

describe('baselines', () => {
  const a = () => baselineFromV1(v1(), { ...emptySave(), totals: { entered: 2, titles: 1, best: 'champion' } }, 'install-a', new Date('2026-01-01'));
  const b = () => {
    const p = v1();
    p.matches = { played: 23, won: 15, wins: { easy: 6, normal: 7, hard: 1 }, friendWins: 1 };
    p.completed = ['practice', 'alternate'];
    p.belt = 'green';
    return baselineFromV1(p, { ...emptySave(), totals: { entered: 4, titles: 2, best: 'champion' } }, 'install-b', new Date('2026-02-01'));
  };
  it('keep the larger of each (default) or add them together; union-safe facts always merge', () => {
    const max = combinedBaseline([a(), { ...b(), policy: 'max' }])!;
    expect(max.progress.matches).toEqual({ played: 23, won: 15, wins: { easy: 6, normal: 7, hard: 1 }, friendWins: 1 });
    expect(max.progress.belt).toBe('green');
    expect(max.progress.completed.sort()).toEqual(['alternate', 'body10', 'head5', 'practice']);
    expect(max.tournament.totals).toEqual({ entered: 4, titles: 2, best: 'champion' });
    const add = combinedBaseline([a(), { ...b(), policy: 'add' }])!;
    expect(add.progress.matches.played).toBe(32);
    expect(add.progress.matches.won).toBe(21);
    expect(add.tournament.totals.entered).toBe(6);
  });
  it('the same content always hashes the same', () => {
    expect(a().hash).toBe(a().hash);
    expect(b().hash).not.toBe(a().hash);
  });
});

describe('achievements', () => {
  const base = () => ({ progress: (({ fighter: _f, ...p }) => p)(defaultProgress()), totals: { entered: 0, titles: 0, best: null }, stats: emptyStats() });
  it('has the 17 achievements of handoff §5.2', () => {
    expect(ACHIEVEMENTS).toHaveLength(17);
    expect(ACHIEVEMENTS.filter((x) => !x.retroactive).map((x) => x.id)).toEqual(['first-knockout']);
  });
  it('evaluates each rule', () => {
    const i = base();
    expect(achievedIds(i)).toEqual([]);
    i.progress.matches = { played: 60, won: 50, wins: { easy: 40, normal: 9, hard: 1 }, friendWins: 0 };
    expect(achievedIds(i)).toEqual(['first-victory', 'ten-wins', 'fifty-wins', 'beat-red', 'beat-black']);
    i.progress.matches.friendWins = 1;
    i.stats.knockouts = 1;
    i.totals.titles = 3;
    i.progress.completed = ['moving'];
    expect(achievedIds(i)).toEqual(expect.arrayContaining(['friendly-rivalry', 'first-knockout', 'first-championship', 'three-time-champion', 'first-challenge']));
    expect(achievedIds(i)).not.toContain('target-sweep');
    i.progress.completed = ['body10', 'head5', 'alternate', 'moving', 'combo-front-round', 'combo-lead-rear', 'combo-side-back', 'block-counter'];
    expect(achievedIds(i)).toEqual(expect.arrayContaining(['target-sweep', 'combination-mastery', 'block-and-counter']));
    i.progress.records.head5 = { completions: 1, attempts: 1, bestAccuracy: 0.9, bestScore: 5, bestTime: 10, bestCombo: 1 };
    expect(achievedIds(i)).toContain('sharp-eye');
    i.progress.landed.round = 200;
    expect(achievedIds(i)).not.toContain('roundhouse-250');
    i.stats.landed.round = 50; // training + matches
    expect(achievedIds(i)).toContain('roundhouse-250');
    i.progress.belt = 'yellow';
    expect(achievedIds(i)).toContain('yellow-belt');
    expect(achievedIds(i)).not.toContain('green-belt');
    i.progress.belt = 'green';
    expect(achievedIds(i)).toEqual(expect.arrayContaining(['yellow-belt', 'green-belt']));
    expect(achievedIds(i)).toHaveLength(17);
  });
  it('dates an achievement the first time it becomes true, once', () => {
    const p = new Profile(new MemKV(), clock);
    p.record('match.finished', { mode: 'arcade', vs: 'ai', difficulty: 'easy', won: true });
    p.record('match.finished', { mode: 'arcade', vs: 'ai', difficulty: 'easy', won: true });
    expect(p.events.filter((e) => e.kind === 'achievement.earned' && (e.payload as { id: string }).id === 'first-victory')).toHaveLength(1);
    expect(p.view.earned['first-victory']).toMatch(/^2026-12-06/);
  });
});

describe('mastery and belts', () => {
  it('uses the 0 / 25 / 100 / 250 thresholds from one config', () => {
    expect(MASTERY.levels.map((l) => [l.name, l.at])).toEqual([
      ['Learning', 0],
      ['Practised', 25],
      ['Confident', 100],
      ['Mastered', 250],
    ]);
    expect(masteryOf(0)).toMatchObject({ name: 'Learning', toNext: 25, nextName: 'Practised' });
    expect(masteryOf(24).name).toBe('Learning');
    expect(masteryOf(25).name).toBe('Practised');
    expect(masteryOf(248)).toMatchObject({ name: 'Confident', toNext: 2, nextName: 'Mastered' });
    expect(masteryOf(250)).toMatchObject({ name: 'Mastered', toNext: null, nextName: null });
  });
  it('keeps the belt requirements exactly as before', () => {
    expect(Object.fromEntries(Object.entries(BELT_REQUIREMENTS).map(([b, r]) => [b, r.map((x) => [x.id, x.label])]))).toEqual({
      yellow: [
        ['practice-basics', 'Technique practice: land a front kick, roundhouse, side kick and punch'],
        ['challenge-body10', 'Complete the Body kick challenge'],
        ['accuracy-60', 'Reach 60% accuracy in a target challenge'],
        ['win-white', 'Win a sparring match (White belt opponent or harder)'],
      ],
      green: [
        ['combos', 'Complete three combination drills'],
        ['accuracy-75', 'Reach 75% accuracy in Alternating targets'],
        ['defense', 'Complete the Block → Counter drill'],
        ['win-red', 'Win a sparring match (Red belt opponent or harder)'],
      ],
    });
  });
});
