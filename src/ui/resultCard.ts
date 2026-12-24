import type { SeriesRecord } from '../game/challenge/rivalry';
import { FORMAT_LABEL } from '../game/challenge/series';
import { CHARACTERS, isCharacterId } from '../game/render/characterFactory';

/**
 * Phase 17B: shareable series result cards. The card shows only what both
 * players saw on screen: the nicknames they chose, their fighters, the game
 * scores and the date. Never the room code, invite link, rivalry ids, account
 * details or connection data (the model below is the whole input to drawing).
 */
export interface CardModel {
  headline: string;
  format: string;
  me: { nick: string; fighter: string };
  them: { nick: string; fighter: string };
  score: [number, number];
  games: { label: string; won: boolean | null; detail: string }[];
  date: string;
}

const fighterName = (id: string) => (isCharacterId(id) ? CHARACTERS[id].name : 'Fighter');
const HEADLINE = { won: 'Series won', lost: 'Series lost', draw: 'Series drawn', abandoned: 'Series unfinished' } as const;

export function cardModel(r: SeriesRecord): CardModel {
  const myWins = r.games.filter((g) => g.won === true).length;
  const theirWins = r.games.filter((g) => g.won === false).length;
  const first = r.games[0];
  const last = r.games[r.games.length - 1] ?? first;
  return {
    headline: HEADLINE[r.result],
    format: FORMAT_LABEL[r.format],
    me: { nick: r.myNick, fighter: fighterName(last?.fighters[0] ?? '') },
    them: { nick: r.rival.nick, fighter: fighterName(last?.fighters[1] ?? '') },
    score: [myWins, theirWins],
    games: r.games.map((g, i) => ({
      label: `Game ${i + 1}`,
      won: g.won,
      detail: `${g.won === null ? 'Draw' : g.won ? 'Won' : 'Lost'} · rounds ${g.me[0]}–${g.them[0]}${g.me[1] + g.them[1] > 0 ? ` · points ${g.me[1]}–${g.them[1]}` : ''}`,
    })),
    date: new Date(r.at).toISOString().slice(0, 10),
  };
}

export const CARD_W = 1200;
export const CARD_H = 630;
const INK = '#15120F';
const FG = '#EFE6D8';
const MUTED = '#A99F90';
const BRASS = '#C9A062';
const CHUNG = '#3C6BC4';
const HONG = '#C0443A';
const DISPLAY = "'Hahmlet', 'Noto Serif KR', Georgia, serif";
const UI = "'IBM Plex Sans', 'IBM Plex Sans KR', system-ui, sans-serif";

/** Draw a card (1200 × 630, the usual link-preview size). */
export function drawCard(m: CardModel, canvas: HTMLCanvasElement = document.createElement('canvas')): HTMLCanvasElement {
  canvas.width = CARD_W;
  canvas.height = CARD_H;
  const c = canvas.getContext('2d');
  if (!c) return canvas;
  c.fillStyle = INK;
  c.fillRect(0, 0, CARD_W, CARD_H);
  // Mat: the blue/red corners as two soft bands, the brass rule of the menus.
  const g = c.createLinearGradient(0, 0, CARD_W, 0);
  g.addColorStop(0, 'rgba(60,107,196,0.22)');
  g.addColorStop(0.5, 'rgba(21,18,15,0)');
  g.addColorStop(1, 'rgba(192,68,58,0.22)');
  c.fillStyle = g;
  c.fillRect(0, 0, CARD_W, CARD_H);
  c.fillStyle = BRASS;
  c.fillRect(72, 96, 64, 2);

  c.textBaseline = 'alphabetic';
  c.fillStyle = FG;
  c.font = `300 34px ${DISPLAY}`;
  c.fillText('DOJANG', 72, 76);
  c.fillStyle = MUTED;
  c.font = `400 22px ${UI}`;
  c.textAlign = 'right';
  c.fillText(`${m.format} · ${m.date}`, CARD_W - 72, 76);
  c.textAlign = 'left';

  c.fillStyle = FG;
  c.font = `400 64px ${DISPLAY}`;
  c.fillText(m.headline, 72, 180);

  // Players and the series score.
  const fit = (text: string, max: number) => {
    let t = text;
    while (c.measureText(t).width > max && t.length > 1) t = t.slice(0, -1);
    return t === text ? t : `${t}…`;
  };
  const side = (x: number, align: CanvasTextAlign, p: { nick: string; fighter: string }, colour: string) => {
    c.textAlign = align;
    c.fillStyle = colour;
    c.fillRect(align === 'left' ? x : x - 6, 230, 6, 92);
    const tx = align === 'left' ? x + 24 : x - 24;
    c.fillStyle = FG;
    c.font = `500 40px ${UI}`;
    c.fillText(fit(p.nick, 380), tx, 272);
    c.fillStyle = MUTED;
    c.font = `400 24px ${UI}`;
    c.fillText(p.fighter, tx, 312);
  };
  side(72, 'left', m.me, CHUNG);
  side(CARD_W - 72, 'right', m.them, HONG);
  c.textAlign = 'center';
  c.fillStyle = FG;
  c.font = `300 96px ${DISPLAY}`;
  c.fillText(`${m.score[0]} – ${m.score[1]}`, CARD_W / 2, 310);

  // Games.
  c.textAlign = 'left';
  const top = 384;
  const rowH = Math.min(44, 200 / Math.max(1, m.games.length));
  m.games.forEach((gm, i) => {
    const y = top + i * rowH;
    c.fillStyle = gm.won === null ? MUTED : gm.won ? BRASS : 'rgba(239,230,216,0.28)';
    c.beginPath();
    c.arc(84, y - 8, 8, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = FG;
    c.font = `500 24px ${UI}`;
    c.fillText(gm.label, 108, y);
    c.fillStyle = MUTED;
    c.font = `400 24px ${UI}`;
    c.fillText(gm.detail, 240, y);
  });
  return canvas;
}

export function cardFileName(m: CardModel) {
  return `dojang-series-${m.date}.png`;
}

const toBlob = (canvas: HTMLCanvasElement) => new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/png'));

/** Save the card as a PNG. */
export async function downloadCard(m: CardModel) {
  const blob = await toBlob(drawCard(m));
  if (!blob) return false;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = cardFileName(m);
  document.body.append(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  return true;
}

/** True when this browser can share an image file (most phones). */
export function canShareCard() {
  try {
    if (typeof navigator.share !== 'function' || typeof navigator.canShare !== 'function' || typeof File === 'undefined') return false;
    return navigator.canShare({ files: [new File([new Uint8Array(1)], 'x.png', { type: 'image/png' })] });
  } catch {
    return false;
  }
}

/** Share the card with the system share sheet; falls back to a download. */
export async function shareCard(m: CardModel): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const blob = await toBlob(drawCard(m));
  if (!blob) return 'cancelled';
  const file = new File([blob], cardFileName(m), { type: 'image/png' });
  if (canShareCard()) {
    try {
      // No URL: the invite link is a room credential and never goes on a card.
      await navigator.share({ files: [file], title: 'DOJANG', text: `${m.headline} ${m.score[0]}–${m.score[1]} · ${m.format}` });
      return 'shared';
    } catch {
      return 'cancelled';
    }
  }
  return (await downloadCard(m)) ? 'downloaded' : 'cancelled';
}
