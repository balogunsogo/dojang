import { useEffect, useMemo, useState } from 'react';
import { recordFromSeries, rivals as summarize, type SeriesRecord } from '../game/challenge/rivalry';
import { FORMAT_LABEL, type Series, type Side, WINS_NEEDED, isDone, leader, score, seriesWinner } from '../game/challenge/series';
import { clearChallenge, type SavedChallenge } from '../game/netplay/NetClient';
import { profile } from '../game/profile/profile';
import { useChallenge } from '../store/useChallenge';
import { canShareCard, cardModel, drawCard, downloadCard, shareCard } from './resultCard';
import { GroupLabel, PrimaryButton, QuietButton, ScreenShell } from './kit';

/**
 * Phase 17B: friend-challenge pieces shared by the lobby, the match HUD, the
 * result panel and the rivalry screen.
 */

export interface SeriesView {
  mine: number;
  theirs: number;
  need: number;
  game: number;
  done: boolean;
  /** 'me' | 'them' | null (level). */
  lead: 'me' | 'them' | null;
  winner: 'me' | 'them' | 'draw' | null;
}

export function seriesView(s: Series, mine: Side): SeriesView {
  const sc = score(s);
  const l = leader(s);
  const w = seriesWinner(s);
  const who = (x: Side) => (x === mine ? 'me' : 'them');
  return {
    mine: mine === 'h' ? sc.h : sc.g,
    theirs: mine === 'h' ? sc.g : sc.h,
    need: WINS_NEEDED[s.format],
    game: s.games.length + (isDone(s) ? 0 : 1),
    done: isDone(s),
    lead: l === null ? null : who(l),
    winner: w === null ? null : w === 'draw' ? 'draw' : who(w),
  };
}

/** "You lead 2–1", "Level 1–1", "You win the series 3–1". */
export function seriesLine(v: SeriesView, peer: string): string {
  const sc = `${v.mine}–${v.theirs}`;
  if (v.winner === 'me') return `You win the series ${sc}`;
  if (v.winner === 'them') return `${peer} wins the series ${v.theirs}–${v.mine}`;
  if (v.winner === 'draw') return `Series drawn ${sc}`;
  if (v.lead === 'me') return `You lead ${sc}`;
  if (v.lead === 'them') return `${peer} leads ${v.theirs}–${v.mine}`;
  return `Level ${sc}`;
}

/** One mark per game (won, lost, drawn) plus the games still to play. */
export function SeriesTrack({ series, mine, peer, compact = false, formatOnly = false }: { series: Series; mine: Side; peer: string; compact?: boolean; formatOnly?: boolean }) {
  const v = seriesView(series, mine);
  const single = series.format === 'single';
  const slots = single ? 1 : v.need * 2 - 1;
  const games = series.games;
  return (
    <div className={`series-track${compact ? ' compact' : ''}`} data-testid="series-track">
      <p className="series-line" role="status" aria-live="polite" data-testid="series-line">
        {!formatOnly && <span>{seriesLine(v, peer)} · </span>}
        <span className="muted">
          {FORMAT_LABEL[series.format]}
          {!single && ` · first to ${v.need}`}
        </span>
      </p>
      {!compact && (
        <ol className="series-games" aria-label="Games">
          {Array.from({ length: Math.max(slots, games.length) }, (_, i) => {
            const g = games[i];
            const res = !g ? 'todo' : g.winner === null ? 'draw' : g.winner === mine ? 'won' : 'lost';
            const me = mine === 'h' ? 0 : 1;
            const label = !g ? `Game ${i + 1}: ${i === games.length && !v.done ? 'next' : 'not played'}` : `Game ${i + 1}: ${res === 'draw' ? 'drawn' : res}, rounds ${g.rounds[me]}–${g.rounds[1 - me]}`;
            return (
              <li key={i} className={`g ${res}${!g && i === games.length && !v.done ? ' next' : ''}`} aria-label={label} data-testid={`series-game-${i + 1}`}>
                <i aria-hidden />
                <span className="n">G{i + 1}</span>
                <span className="r">{g ? `${g.rounds[me]}–${g.rounds[1 - me]}` : i === games.length && !v.done ? 'next' : '—'}</span>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}

/** In-match badge: game number and the series score. */
export function SeriesBadge({ series, mine }: { series: Series; mine: Side }) {
  if (series.format === 'single') return null;
  const v = seriesView(series, mine);
  return (
    <div className="series-badge" data-testid="series-badge" aria-label={`Game ${v.game} of a ${FORMAT_LABEL[series.format].toLowerCase()}, series ${v.mine} to ${v.theirs}`}>
      <span>Game {v.game}</span>
      <b>
        {v.mine}–{v.theirs}
      </b>
    </div>
  );
}

/** Card preview with download and share. */
export function CardActions({ record }: { record: SeriesRecord }) {
  const model = useMemo(() => cardModel(record), [record]);
  const [url, setUrl] = useState<string | null>(null);
  const [msg, setMsg] = useState('');
  useEffect(() => {
    try {
      setUrl(drawCard(model).toDataURL('image/png'));
    } catch {
      setUrl(null);
    }
  }, [model]);
  const share = canShareCard();
  return (
    <div className="card-actions" data-testid="card-actions">
      {url && <img className="card-preview" src={url} alt={`Result card: ${model.headline}, ${model.score[0]}–${model.score[1]}, ${model.format}`} data-testid="card-preview" />}
      <div className="row">
        <QuietButton
          testid="card-download"
          onClick={() => {
            void downloadCard(model).then((ok) => setMsg(ok ? 'Card saved.' : 'Couldn’t save the card.'));
          }}
        >
          Download card
        </QuietButton>
        {share && (
          <QuietButton
            testid="card-share"
            onClick={() => {
              void shareCard(model).then((r) => setMsg(r === 'shared' ? 'Shared.' : r === 'downloaded' ? 'Card saved.' : ''));
            }}
          >
            Share card
          </QuietButton>
        )}
      </div>
      <p className="caption" role="status">
        {msg || 'The card shows names, fighters and scores only.'}
      </p>
    </div>
  );
}

/** The latest record of a series (for its card), or null until it has been recorded. */
export function useSeriesRecord(uid: string | undefined): SeriesRecord | null {
  const r = useChallenge((s) => s.rivals);
  return uid ? (r.series.find((x) => x.uid === uid) ?? null) : null;
}

/** An unfinished challenge this browser can rejoin. */
export function ResumeChallenge({ saved, onResume, onDiscard }: { saved: SavedChallenge; onResume(): void; onDiscard(): void }) {
  const side: Side = saved.role === 'host' ? 'h' : 'g';
  const v = seriesView(saved.series, side);
  const peer = saved.peerNick || 'your friend';
  return (
    <div className="resume-challenge" data-testid="resume-challenge">
      <GroupLabel>Unfinished challenge</GroupLabel>
      <p className="body-copy">
        {FORMAT_LABEL[saved.series.format]} against <b>{peer}</b> · {seriesLine(v, peer)}
      </p>
      <div className="row">
        <PrimaryButton onClick={onResume} testid="resume-rejoin">
          Rejoin
        </PrimaryButton>
        <QuietButton onClick={onDiscard} testid="resume-discard">
          Discard
        </QuietButton>
      </div>
    </div>
  );
}

/** Discarding a saved challenge records it as unfinished (when anything was played). */
export function discardSaved(saved: SavedChallenge, myNick: string) {
  clearChallenge();
  if (!saved.peerRid || saved.series.games.length === 0) return;
  profile().recordSeries(recordFromSeries(saved.series, saved.role === 'host' ? 'h' : 'g', { rid: saved.peerRid, nick: saved.peerNick }, myNick));
}

const OUTCOME: Record<SeriesRecord['result'], string> = { won: 'Won', lost: 'Lost', draw: 'Drawn', abandoned: 'Unfinished' };
const fmtDate = (ms: number) => new Date(ms).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

/** Rivalry history: head-to-head per friend, and each series with its card. */
export function RivalsPanel({ onBack }: { onBack(): void }) {
  const r = useChallenge((s) => s.rivals);
  const list = useMemo(() => summarize(r), [r]);
  const [open, setOpen] = useState<string | null>(list[0]?.rid ?? null);
  const [card, setCard] = useState<string | null>(null);
  return (
    <ScreenShell title="Rivals" titleId="t-rivals" onBack={onBack} backLabel="Play a friend" className="rivals-screen">
      {list.length === 0 ? (
        <p className="body-copy" data-testid="rivals-empty">
          No challenges yet. Play a best-of-five against a friend online and your head-to-head record appears here.
        </p>
      ) : (
        <ul className="rivals" data-testid="rivals-list">
          {list.map((x) => {
            const expanded = open === x.rid;
            return (
              <li key={x.rid} className={`rival${expanded ? ' open' : ''}`} data-testid="rival">
                <button type="button" className="rival-head" aria-expanded={expanded} onClick={() => setOpen(expanded ? null : x.rid)}>
                  <span className="name">{x.nick}</span>
                  <span className="h2h" aria-label={`Series ${x.seriesWon} won, ${x.seriesLost} lost; games ${x.gamesWon} won, ${x.gamesLost} lost`}>
                    <b>
                      {x.seriesWon}–{x.seriesLost}
                    </b>{' '}
                    series · {x.gamesWon}–{x.gamesLost} games
                  </span>
                  <span className="muted">Last played {fmtDate(x.last)}</span>
                </button>
                {expanded && (
                  <ol className="rival-series">
                    {x.records.map((rec) => {
                      const mine = rec.games.filter((g) => g.won === true).length;
                      const theirs = rec.games.filter((g) => g.won === false).length;
                      return (
                        <li key={rec.uid} data-testid="rival-series">
                          <div className="line">
                            <span className={`outcome ${rec.result}`}>{OUTCOME[rec.result]}</span>
                            <span>
                              {mine}–{theirs} · {FORMAT_LABEL[rec.format]}
                            </span>
                            <span className="muted">{fmtDate(rec.at)}</span>
                            <QuietButton className="small" testid="rival-card" onClick={() => setCard(card === rec.uid ? null : rec.uid)}>
                              {card === rec.uid ? 'Hide card' : 'Card'}
                            </QuietButton>
                          </div>
                          {card === rec.uid && <CardActions record={rec} />}
                        </li>
                      );
                    })}
                  </ol>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <p className="caption">History is kept on this device{profile().owner.owner.startsWith('user:') ? ' and in your account' : ''}. Friends are known only by the name they chose.</p>
    </ScreenShell>
  );
}
