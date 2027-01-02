import { create } from 'zustand';
import { type Rivalries, recordable, recordFromSeries } from '../game/challenge/rivalry';
import { isDone, type Series } from '../game/challenge/series';
import { net } from '../game/netplay/NetClient';
import { profile } from '../game/profile/profile';

/**
 * Phase 17B: rivalry history for the UI, and the watcher that records each
 * challenge series once it is decided — or as abandoned when the players
 * leave, the room closes or the series is restarted part-way through.
 * Records merge by series id, so a series seen again (a resume, a second
 * report) is still stored once.
 */
interface ChallengeStore {
  rivals: Rivalries;
}

export const useChallenge = create<ChallengeStore>(() => ({ rivals: profile().rivals }));

profile().subscribe(() => {
  const r = profile().rivals;
  if (useChallenge.getState().rivals !== r) useChallenge.setState({ rivals: r });
});

interface Tracked {
  series: Series;
  side: 'h' | 'g';
  rival: { rid: string; nick: string } | null;
  myNick: string;
}
let tracked: Tracked | null = null;

function record(t: Tracked) {
  if (!t.rival || !recordable(t.series)) return;
  profile().recordSeries(recordFromSeries(t.series, t.side, t.rival, t.myNick));
}

function watch() {
  const s = net.state;
  const cur = s.series;
  // The series being tracked ended without a result: leaving, a closed room, or a restart.
  if (tracked && (!cur || cur.uid !== tracked.series.uid)) {
    if (!isDone(tracked.series)) record(tracked);
    tracked = null;
  }
  if (!cur || !s.role) return;
  const was = tracked?.series;
  tracked = { series: cur, side: s.role === 'host' ? 'h' : 'g', rival: s.rival ?? tracked?.rival ?? null, myNick: s.me.nick };
  if (isDone(cur) && (!was || !isDone(was))) record(tracked);
}
net.subscribe(watch);

/** This player's opaque rivalry id (sent to friends instead of anything identifying). */
export const myRivalId = () => profile().rivals.rid;
