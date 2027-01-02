import { useEffect, useState, useSyncExternalStore } from 'react';
import { type InputKind, loadChallenge, type MatchCfg, net, onlineEnabled } from '../game/netplay/NetClient';
import { FORMAT_LABEL, type SeriesFormat } from '../game/challenge/series';
import { myRivalId } from '../store/useChallenge';
import { discardSaved, ResumeChallenge, SeriesTrack } from './Challenge';
import { loadFighterAsset, CHARACTERS, type CharacterId, isCharacterId, nextFighter, ROSTER } from '../game/render/characterFactory';
import { isTouchDevice } from '../game/render/quality';
import { type MenuPanel, useGameStore } from '../store/useGameStore';
import { ArenaPicker } from './ArenaPicker';
import { ARENA_INFO, hostArena } from '../game/render/arenas/ids';
import { BeltMarker, GroupLabel, OptionGroup, OptionRow, PrimaryButton, QuietButton, ScreenShell, Segmented } from './kit';

export const useNet = () => useSyncExternalStore(net.subscribe, net.getState);

const NICK_KEY = 'dojang.nick';
function loadNick() {
  try {
    return localStorage.getItem(NICK_KEY) ?? '';
  } catch {
    return '';
  }
}
function saveNick(n: string) {
  try {
    localStorage.setItem(NICK_KEY, n);
  } catch {
    /* ignore */
  }
}
const cleanNick = (n: string) => n.replace(/\s+/g, ' ').trim().slice(0, 16);

function inputKind(): InputKind {
  const pads = navigator.getGamepads?.() ?? [];
  if (Array.from(pads).some((p) => p?.connected)) return 'gamepad';
  return isTouchDevice() ? 'touch' : 'keyboard';
}
const INPUT_LABEL: Record<InputKind, string> = { keyboard: 'Keyboard', touch: 'Touch', gamepad: 'Gamepad' };

/** Invite link opened (`?room=CODE`): go straight to the join screen. */
export function roomFromUrl(): string | null {
  const c = new URLSearchParams(location.search).get('room');
  return c && onlineEnabled() ? c.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8) : null;
}
function clearRoomParam() {
  const u = new URL(location.href);
  if (!u.searchParams.has('room')) return;
  u.searchParams.delete('room');
  history.replaceState(null, '', u.toString());
}

/** Six name rows in a 2 x 3 grid, filled column-first (DOM order = roster order). */
function FighterPick({ value, onChange, group }: { value: CharacterId; onChange(id: CharacterId): void; group: string }) {
  return (
    <OptionGroup label="Fighter" className="fighter-pick" >
      {ROSTER.map((id) => (
        <OptionRow key={id} compact group={group} name={id} checked={value === id} onSelect={() => onChange(id)} title={CHARACTERS[id].name} testid={`${group}-${id}`} />
      ))}
    </OptionGroup>
  );
}
const fighterName = (id: string) => (isCharacterId(id) ? CHARACTERS[id].name : 'Unknown fighter');

function RulesPick({ cfg, onChange }: { cfg: MatchCfg; onChange(c: Partial<MatchCfg>): void }) {
  return (
    <>
      <Segmented
        label="Rules"
        testid="friend-rules"
        value={cfg.mode}
        onChange={(mode) => onChange({ mode })}
        options={[
          ['arcade', 'Arcade'],
          ['competitive', 'Competitive'],
        ]}
      />
      {cfg.mode === 'competitive' && (
        <Segmented
          label="Round length"
          small
          value={cfg.round}
          onChange={(round) => onChange({ round })}
          options={[
            [60, '1:00'],
            [90, '1:30'],
            [120, '2:00'],
          ]}
        />
      )}
    </>
  );
}

/* ── Play a friend: same device or online ──────────────────────────── */
/** Coming back from Rivals or a room returns to the tab the player was on. */
let lastWhere: 'couch' | 'online' = 'couch';
export function FriendSetup({ onBack, leave, go }: { onBack(): void; leave(fn: () => void): void; go(p: MenuPanel): void }) {
  const progress = useGameStore((s) => s.progress);
  const rounds = useGameStore((s) => s.settings.compRoundSeconds);
  const online = onlineEnabled();
  const [where, setWhereState] = useState<'couch' | 'online'>(online ? lastWhere : 'couch');
  const setWhere = (v: 'couch' | 'online') => setWhereState((lastWhere = v));
  const arena = useGameStore((s) => s.settings.arena);
  const [cfg, setCfg] = useState<MatchCfg>({ mode: 'arcade', round: rounds });
  const [p2, setP2] = useState<CharacterId>(nextFighter(progress.fighter));
  const [nick, setNick] = useState(loadNick);
  const [code, setCode] = useState('');
  const [fmt, setFmt] = useState<SeriesFormat>('bo5');
  const [saved, setSaved] = useState(() => (online ? loadChallenge() : null));
  const me = () => ({ nick: cleanNick(nick) || 'Player', fighter: progress.fighter, belt: progress.belt, ready: false, input: inputKind(), rid: myRivalId() });

  const startCouch = () =>
    leave(() => {
      useGameStore.getState().updateSettings({ compRoundSeconds: cfg.round });
      useGameStore.getState().startVersus(
        {
          kind: 'local',
          characters: [progress.fighter, p2],
          belts: [progress.belt, 'white'],
          names: [`P1 · ${CHARACTERS[progress.fighter].short}`, `P2 · ${CHARACTERS[p2].short}`],
          me: 0,
        },
        cfg.mode,
      );
    });
  const host = () => {
    saveNick(cleanNick(nick));
    net.host(me(), { ...cfg, arena, series: fmt });
    go('online');
  };
  const resume = () => {
    if (!saved) return;
    saveNick(cleanNick(nick));
    net.resume(saved, me());
    go('online');
  };
  const join = () => {
    saveNick(cleanNick(nick));
    net.join(code, me());
    go('online');
  };

  return (
    <ScreenShell
      title="Play a friend"
      titleId="t-friend"
      onBack={onBack}
      className={where === 'couch' ? 'has-arena' : ''}
      footer={
        where === 'couch' ? (
          <PrimaryButton onClick={startCouch} hint="Enter" testid="start-couch">
            Start match
          </PrimaryButton>
        ) : (
          <PrimaryButton onClick={host} hint="Enter" testid="create-room">
            Create room
          </PrimaryButton>
        )
      }
    >
      {online && (
        <Segmented
          label="Where"
          testid="friend-where"
          value={where}
          onChange={(v) => setWhere(v)}
          options={[
            ['couch' as const, 'Same device'],
            ['online', 'Online'],
          ]}
        />
      )}
      {where === 'online' && saved && (
        <ResumeChallenge
          saved={saved}
          onResume={resume}
          onDiscard={() => {
            discardSaved(saved, cleanNick(nick) || 'Player');
            setSaved(null);
          }}
        />
      )}
      <GroupLabel>Rules</GroupLabel>
      <RulesPick cfg={cfg} onChange={(c) => setCfg({ ...cfg, ...c })} />
      {where === 'online' && <SeriesPick value={fmt} onChange={setFmt} />}
      {where === 'couch' ? (
        <>
          <GroupLabel>Player 2 fighter</GroupLabel>
          <FighterPick value={p2} onChange={setP2} group="p2-fighter" />
          <p className="body-copy">
            Player 1 is <strong>{CHARACTERS[progress.fighter].name}</strong> in the blue corner (change it in Choose fighter). Only player 1’s progress is saved; a win counts toward the yellow belt.
          </p>
          <ArenaPicker value={arena} onChange={(v) => useGameStore.getState().updateSettings({ arena: v })} />
          <GroupLabel>Controls</GroupLabel>
          <ul className="caption couch-keys">
            <li>Two gamepads: one each. Tap View / Create to cycle sets, or hold and aim the right stick.</li>
            <li>Technique sets: P1 uses 1–4 or R. P2 uses 7–0, [ or Num 7.</li>
            <li>One gamepad: player 2 uses it, player 1 the keyboard.</li>
            <li>One keyboard: player 1 on WASD + J K L U I (Space guard, Shift dash, Q switch, E high); player 2 on the arrows + numpad 1–5 (0 guard, Enter dash, . switch, 6 high), or , . / ; ' without a numpad.</li>
          </ul>
        </>
      ) : (
        <>
          <GroupLabel>Your name</GroupLabel>
          <input className="text-input" aria-label="Your name" maxLength={16} placeholder="Nickname" value={nick} onChange={(e) => setNick(e.target.value)} data-testid="nick" />
          <p className="body-copy">Create a room and send your friend the link. You start as {CHARACTERS[progress.fighter].name} in the blue corner; corners swap on every rematch.</p>
          <GroupLabel>Have a code?</GroupLabel>
          <div className="row">
            <input className="text-input code" aria-label="Room code" maxLength={8} placeholder="ABC123" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} data-testid="join-code" />
            <QuietButton onClick={join} testid="join-room">
              Join
            </QuietButton>
          </div>
          <p className="caption">Online play connects your devices directly, which shares your IP address with your friend.</p>
          <QuietButton onClick={() => go('rivals')} testid="open-rivals">
            Rivals
          </QuietButton>
        </>
      )}
    </ScreenShell>
  );
}

/** Phase 17B: the challenge format (best of 5 by default). */
function SeriesPick({ value, onChange }: { value: SeriesFormat; onChange(v: SeriesFormat): void }) {
  return (
    <Segmented
      label="Challenge"
      testid="friend-series"
      value={value}
      onChange={onChange}
      options={[
        ['bo5', FORMAT_LABEL.bo5],
        ['bo3', FORMAT_LABEL.bo3],
        ['single', 'Single'],
      ]}
    />
  );
}

/* ── Online lobby ──────────────────────────────────────────────────── */
function PingDot({ ping, direct }: { ping: number | null; direct: boolean }) {
  const q = ping === null ? 'none' : ping <= 80 ? 'good' : ping <= 150 ? 'ok' : 'bad';
  return (
    <span className={`ping ping-${q}`} title={direct ? 'Direct connection' : 'Relayed connection'}>
      <i aria-hidden /> {ping === null ? '—' : `${ping} ms`}
      {ping !== null && !direct && ' · relay'}
    </span>
  );
}

export function OnlineLobby({ onBack }: { onBack(): void }) {
  const s = useNet();
  const progress = useGameStore((st) => st.progress);
  const pending = roomFromUrl();
  const [nick, setNick] = useState(loadNick);
  const [copied, setCopied] = useState(false);
  const [, tick] = useState(0);
  useEffect(() => {
    void loadFighterAsset(); // warm the fighter model while waiting
    const id = window.setInterval(() => tick((n) => n + 1), 500);
    return () => window.clearInterval(id);
  }, []);
  const leaveRoom = () => {
    net.leave();
    clearRoomParam();
    onBack();
  };

  // Invite link: ask for a name, then join.
  if (s.status === 'idle' && pending) {
    const go = () => {
      const n = cleanNick(nick) || 'Player';
      saveNick(n);
      const info = { nick: n, fighter: progress.fighter, belt: progress.belt, ready: false, input: inputKind(), rid: myRivalId() };
      // Reopening the invite link after a reload rejoins the same challenge.
      const saved = loadChallenge();
      if (saved && saved.code === pending && saved.role === 'guest') net.resume(saved, info);
      else net.join(pending, info);
    };
    return (
      <ScreenShell
        title="Join a friend"
        titleId="t-join"
        onBack={leaveRoom}
        footer={
          <PrimaryButton onClick={go} hint="Enter" testid="join-confirm">
            Join room {pending}
          </PrimaryButton>
        }
      >
        <GroupLabel>Your name</GroupLabel>
        <input className="text-input" aria-label="Your name" maxLength={16} placeholder="Nickname" value={nick} onChange={(e) => setNick(e.target.value)} data-testid="nick" autoFocus />
        <p className="caption">Online play connects your devices directly, which shares your IP address with your friend.</p>
      </ScreenShell>
    );
  }

  if (s.status === 'idle' || s.status === 'error') {
    return (
      <ScreenShell title="Online" titleId="t-online" onBack={leaveRoom} footer={<PrimaryButton onClick={leaveRoom}>Back</PrimaryButton>}>
        <p className="feedback warn" role="alert" data-testid="net-error">
          {s.error ?? 'Not connected.'}
        </p>
      </ScreenShell>
    );
  }

  const host = s.role === 'host';
  const share = async () => {
    const url = net.inviteLink();
    try {
      if (navigator.share && isTouchDevice()) await navigator.share({ title: 'DOJANG', text: 'Spar with me in DOJANG', url });
      else {
        // Embedded (itch.io) frames may not be allowed the Clipboard API: copy through a text field instead.
        await navigator.clipboard.writeText(url).catch(() => {
          const t = document.createElement('textarea');
          t.value = url;
          t.setAttribute('readonly', '');
          t.style.cssText = 'position:fixed;opacity:0;pointer-events:none';
          document.body.append(t);
          t.select();
          const ok = document.execCommand('copy');
          t.remove();
          if (!ok) throw new Error('copy failed');
        });
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1500);
      }
    } catch {
      /* cancelled */
    }
  };
  const peerGoneFor = s.peerGoneAt ? Math.round((Date.now() - s.peerGoneAt) / 1000) : 0;
  const countdown = s.countdownEnd ? Math.max(1, Math.ceil((s.countdownEnd - Date.now()) / 1000)) : null;
  const players = [
    { p: s.me, you: true },
    ...(s.peer && s.peerPresent ? [{ p: s.peer, you: false }] : []),
  ];
  const myCorner = host ? s.hostCorner : 1 - s.hostCorner;
  const cornerOf = (you: boolean) => ((you ? myCorner : 1 - myCorner) === 0 ? 'Blue corner' : 'Red corner');
  const side = host ? 'h' : 'g';
  const peerName = s.peer?.nick || 'Your friend';
  const played = s.series?.games.length ?? 0;

  return (
    <ScreenShell
      title={countdown ? `Starting in ${countdown}` : host ? 'Your room' : 'Room'}
      className={host ? 'has-arena' : ''}
      titleId="t-lobby"
      context={s.code ? `Room ${s.code}` : undefined}
      onBack={leaveRoom}
      backLabel="Leave"
      footer={
        s.status === 'connecting' ? (
          <p className="caption">Connecting…</p>
        ) : (
          <PrimaryButton onClick={() => net.updateMe({ ready: !s.me.ready })} hint="Enter" testid="ready" disabled={!s.peerPresent || !!countdown || !net.compatible()}>
            {s.me.ready ? 'Not ready' : 'Ready'}
          </PrimaryButton>
        )
      }
    >
      {s.reconnecting && <p className="feedback warn">Connection lost — reconnecting…</p>}
      {s.notice && (
        <p className="feedback warn" role="status" data-testid="net-notice">
          {s.notice}
        </p>
      )}
      {host && !s.peerPresent && (
        <>
          <p className="body-copy">Send this link to your friend. The room stays open for 30 minutes.</p>
          <p className="room-code" data-testid="room-code">
            {s.code}
          </p>
          <div className="row">
            <PrimaryButton onClick={share} testid="share-link">
              {copied ? 'Link copied' : isTouchDevice() && 'share' in navigator ? 'Share link' : 'Copy link'}
            </PrimaryButton>
          </div>
          {s.peerGoneAt ? <p className="caption">Your friend disconnected {peerGoneFor}s ago. Waiting for them to come back…</p> : <p className="caption">Waiting for your friend…</p>}
        </>
      )}
      {!host && !s.peerPresent && s.status !== 'connecting' && <p className="feedback warn">The host disconnected. Waiting up to 2 minutes for them to come back…</p>}
      <GroupLabel>Players</GroupLabel>
      <OptionGroup label="Players" className="lobby-players">
        {players.map(({ p, you }) => (
          <OptionRow
            key={you ? 'me' : 'peer'}
            group="players"
            checked={p.ready}
            onSelect={() => undefined}
            marker={<BeltMarker belt={p.belt} label={false} />}
            title={
              <>
                {p.nick || 'Player'} {you && <span className="muted">(you)</span>}
              </>
            }
            description={`${cornerOf(you)} · ${fighterName(p.fighter)} · ${INPUT_LABEL[p.input]} · ${p.ready ? 'Ready' : 'Not ready'}`}
          />
        ))}
      </OptionGroup>
      {s.peerPresent && s.peerFighterUnknown && (
        <p className="feedback warn" role="alert" data-testid="net-compat">
          Your friend’s fighter isn’t in this version of DOJANG. Refresh the page to update, then rejoin the room.
        </p>
      )}
      {s.peerPresent && !s.peerFighterUnknown && s.peer?.incompatible && (
        <p className="caption" role="status" data-testid="net-compat">
          Your friend needs to refresh to load your fighter.
        </p>
      )}
      {s.peerPresent && (
        <p className="caption">
          Connection <PingDot ping={s.ping} direct={s.direct} />
          {s.ping !== null && s.ping > 150 && ' — a slow connection: expect some jumps.'}
        </p>
      )}
      {s.series && (
        <>
          <GroupLabel>Challenge</GroupLabel>
          {host && played === 0 ? (
            <SeriesPick value={s.series.format} onChange={(series) => net.setCfg({ series })} />
          ) : (
            <SeriesTrack series={s.series} mine={side} peer={peerName} />
          )}
          <div className="row challenge-row">
            <QuietButton onClick={() => net.swapCorners()} testid="swap-corners">
              Swap corners
            </QuietButton>
            {played > 0 && (
              <QuietButton onClick={() => net.requestRestart()} testid="restart-series">
                {s.restart.me ? 'Restart asked' : 'Restart series'}
              </QuietButton>
            )}
          </div>
          {(s.restart.me || s.restart.peer) && (
            <p className="caption" role="status" data-testid="restart-status">
              {s.restart.me ? `Waiting for ${peerName} to agree to a restart…` : `${peerName} wants to restart the series at 0–0.`}
            </p>
          )}
        </>
      )}
      <GroupLabel>Your fighter</GroupLabel>
      <FighterPick value={s.me.fighter} onChange={(fighter) => net.updateMe({ fighter, ready: false })} group="online-fighter" />
      <GroupLabel>Rules {host ? '' : '(set by the host)'}</GroupLabel>
      {host ? (
        <>
          <RulesPick cfg={s.cfg} onChange={(c) => net.setCfg(c)} />
          <ArenaPicker
            value={hostArena(s.cfg.arena).id}
            onChange={(arena) => {
              net.setCfg({ arena });
              useGameStore.getState().updateSettings({ arena });
            }}
          />
        </>
      ) : (
        <>
          <p className="body-copy">
            {s.cfg.mode === 'competitive' ? `Competitive · ${s.cfg.round / 60 === 1 ? '1:00' : s.cfg.round === 90 ? '1:30' : '2:00'} rounds` : 'Arcade'}
          </p>
          <GuestArenaLine value={s.cfg.arena} />
        </>
      )}
    </ScreenShell>
  );
}

/** Online guest: the host's arena, read-only. */
function GuestArenaLine({ value }: { value: unknown }) {
  const { id, known } = hostArena(value);
  return (
    <p className="body-copy arena-line" data-testid="guest-arena">
      {known ? (
        <>
          Arena · <b>{ARENA_INFO[id].name}</b> · the host’s choice
        </>
      ) : (
        <>
          Arena · <b>{ARENA_INFO[id].name}</b> (your version doesn’t have the host’s arena)
        </>
      )}
    </p>
  );
}

/** Starts the online match when the room says so (from the menu or after a rematch). */
export function useOnlineMatchStarter() {
  const s = useNet();
  useEffect(() => {
    if (s.status !== 'playing' || !s.peer) return;
    // Never start (or substitute) with character data this build can't load.
    if (!isCharacterId(s.me.fighter) || !isCharacterId(s.peer.fighter)) return;
    const hostCorner = s.hostCorner;
    const me = (s.role === 'host' ? hostCorner : 1 - hostCorner) as 0 | 1;
    const mine = s.me;
    const theirs = s.peer;
    const byCorner = me === 0 ? [mine, theirs] : [theirs, mine];
    const st = useGameStore.getState();
    if (st.versus?.matchId === s.matchId) return;
    st.updateSettings({ compRoundSeconds: s.cfg.round });
    st.startVersus(
      {
        kind: 'online',
        characters: [byCorner[0].fighter, byCorner[1].fighter],
        belts: [byCorner[0].belt, byCorner[1].belt],
        names: [byCorner[0].nick || 'Player', byCorner[1].nick || 'Player'],
        me,
        host: s.role === 'host',
        matchId: s.matchId,
        arena: hostArena(s.cfg.arena).id,
      },
      s.cfg.mode,
    );
    // Only a new match id starts a match.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.status, s.matchId]);
}

