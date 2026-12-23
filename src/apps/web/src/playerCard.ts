/**
 * Collectible player cards for the auction, drawn on a canvas in the browser (no server rendering, works offline once loaded,
 * and the same picture can be downloaded or shared to WhatsApp).
 * Front: bokeh green pitch, S-curve multi-layered sweep, photo and vertical name.
 * Back: badge line, Batting stats (Inn, Bat, SR, 4s/6s, Best) and Bowling stats (Bowl, Wickets, Econ, Best figures).
 */
export interface CardData {
  name: string;
  role?: string | null;
  age?: number;
  category?: string;
  tournamentName?: string;
  photo?: string | null; // JPEG data URL
  state?: string;        // pending | sold | unsold | withdrawn
  teamName?: string | null;
  price?: number | null;
  teamTheme?: string | null; // the buying team's card look; unsold players stay white
  career?: any | null;   // summarizeCareer() result, null for a new player
}

export const CARD_W = 600, CARD_H = 840;

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const fmtRate = (v: number | null, digits = 1): string => {
  if (v === null) return '–';
  return Number.isInteger(v) ? String(v) : v.toFixed(digits).replace(/\.0$/, '');
};

export interface CardStats {
  inn: string;
  bat: string;
  sr: string;
  foursSixes: string;
  best: string;
  bowl: string;
  wickets: string;
  econ: string;
  bestFigures: string;
}

/**
 * Formats career numbers into the back-of-card Batting and Bowling stat fields.
 * Missing values render as an en-dash so a new player never gets invented numbers.
 */
export function statsFor(c: any | null | undefined): CardStats {
  if (!c) {
    return {
      inn: '–', bat: '–', sr: '–', foursSixes: '–', best: '–',
      bowl: '–', wickets: '–', econ: '–', bestFigures: '–',
    };
  }
  const matches = num(c.matches);
  const batInn = num(c.battingInnings);
  const runs = num(c.runs);
  const sr = num(c.strikeRate);
  const fours = num(c.fours);
  const sixes = num(c.sixes);
  const highScore = num(c.highScore);

  const bowlInn = num(c.bowlingInnings);
  const wickets = num(c.wickets);
  const econ = num(c.economy);
  const bb = c.bestBowling && num(c.bestBowling.wickets) !== null && num(c.bestBowling.runs) !== null && c.bestBowling.wickets > 0
    ? `${c.bestBowling.wickets}/${c.bestBowling.runs}`
    : null;

  const hasBat = (batInn ?? 0) > 0 || (runs ?? 0) > 0 || (matches ?? 0) > 0;
  const hasBowl = (bowlInn ?? 0) > 0 || (wickets ?? 0) > 0 || (econ !== null && econ > 0) || bb !== null;

  return {
    inn: batInn !== null && batInn > 0 ? String(batInn) : matches !== null && matches > 0 ? String(matches) : '–',
    bat: runs !== null && (runs > 0 || hasBat) ? String(runs) : '–',
    sr: sr !== null && sr > 0 ? fmtRate(sr, 1) : '–',
    foursSixes: fours !== null || sixes !== null ? `${fours ?? 0}/${sixes ?? 0}` : '–',
    best: highScore !== null && highScore > 0 ? String(highScore) : '–',
    bowl: bowlInn !== null && bowlInn > 0 ? String(bowlInn) : hasBowl && matches !== null && matches > 0 ? String(matches) : '–',
    wickets: wickets !== null && (wickets > 0 || hasBowl) ? String(wickets) : '–',
    econ: econ !== null && econ > 0 ? fmtRate(econ, 2) : '–',
    bestFigures: bb ?? '–',
  };
}

export type Pattern = 'none' | 'stripes' | 'chevron' | 'dots';
export interface Theme { key: string; name: string; a: string; b: string; pattern: Pattern; ribbon: string }

/** 25 card looks a team can pick. Keys must match CARD_THEME_KEYS on the server. */
export const THEMES: Theme[] = [
  { key: 'crimson',  name: 'Crimson Red',      a: '#dc2626', b: '#7f1d1d', pattern: 'stripes', ribbon: 'rgba(254, 226, 226, 0.74)' },
  { key: 'royal',    name: 'Royal Blue',       a: '#1d4ed8', b: '#0b1f5c', pattern: 'none',    ribbon: 'rgba(219, 234, 254, 0.74)' },
  { key: 'emerald',  name: 'Emerald Green',    a: '#059669', b: '#064e3b', pattern: 'chevron', ribbon: 'rgba(209, 250, 229, 0.74)' },
  { key: 'amber',    name: 'Sunset Gold',      a: '#d97706', b: '#78350f', pattern: 'dots',    ribbon: 'rgba(254, 243, 199, 0.74)' },
  { key: 'violet',   name: 'Royal Violet',     a: '#7c3aed', b: '#3b0764', pattern: 'stripes', ribbon: 'rgba(237, 233, 254, 0.74)' },
  { key: 'orange',   name: 'Blaze Orange',     a: '#ea580c', b: '#7c2d12', pattern: 'dots',    ribbon: 'rgba(255, 237, 213, 0.74)' },
  { key: 'teal',     name: 'Ocean Teal',       a: '#0d9488', b: '#134e4a', pattern: 'chevron', ribbon: 'rgba(204, 251, 241, 0.74)' },
  { key: 'noir',     name: 'Obsidian Noir',    a: '#4b5563', b: '#090d16', pattern: 'dots',    ribbon: 'rgba(226, 232, 240, 0.74)' },
  { key: 'pink',     name: 'Electric Magenta', a: '#db2777', b: '#831843', pattern: 'none',    ribbon: 'rgba(252, 231, 243, 0.74)' },
  { key: 'sky',      name: 'Sky Blue',         a: '#0284c7', b: '#0c4a6e', pattern: 'chevron', ribbon: 'rgba(224, 242, 254, 0.74)' },
  { key: 'maroon',   name: 'Deep Maroon',      a: '#be123c', b: '#4c0519', pattern: 'stripes', ribbon: 'rgba(255, 228, 230, 0.74)' },
  { key: 'indigo',   name: 'Midnight Indigo',  a: '#4f46e5', b: '#1e1b4b', pattern: 'dots',    ribbon: 'rgba(224, 231, 255, 0.74)' },
  { key: 'ruby',     name: 'Ruby Flame',       a: '#e11d48', b: '#881337', pattern: 'chevron', ribbon: 'rgba(255, 228, 230, 0.74)' },
  { key: 'cobalt',   name: 'Cobalt Surge',     a: '#2563eb', b: '#1e3a8a', pattern: 'stripes', ribbon: 'rgba(219, 234, 254, 0.74)' },
  { key: 'jade',     name: 'Jade Forest',      a: '#15803d', b: '#14532d', pattern: 'dots',    ribbon: 'rgba(220, 252, 231, 0.74)' },
  { key: 'copper',   name: 'Burnished Copper', a: '#c2410c', b: '#6c240a', pattern: 'stripes', ribbon: 'rgba(255, 237, 213, 0.74)' },
  { key: 'plum',     name: 'Imperial Plum',    a: '#9333ea', b: '#4c1d95', pattern: 'chevron', ribbon: 'rgba(243, 232, 255, 0.74)' },
  { key: 'coral',    name: 'Coral Pulse',      a: '#f43f5e', b: '#9f1239', pattern: 'none',    ribbon: 'rgba(255, 228, 230, 0.74)' },
  { key: 'cyan',     name: 'Arctic Cyan',      a: '#0891b2', b: '#164e63', pattern: 'dots',    ribbon: 'rgba(207, 250, 254, 0.74)' },
  { key: 'slate',    name: 'Steel Slate',      a: '#475569', b: '#1e293b', pattern: 'stripes', ribbon: 'rgba(226, 232, 240, 0.74)' },
  { key: 'rose',     name: 'Rose Quartz',      a: '#be185d', b: '#500724', pattern: 'chevron', ribbon: 'rgba(252, 231, 243, 0.74)' },
  { key: 'lime',     name: 'Pitch Lime',       a: '#65a30d', b: '#365314', pattern: 'dots',    ribbon: 'rgba(236, 252, 203, 0.74)' },
  { key: 'bronze',   name: 'Vintage Bronze',   a: '#b45309', b: '#451a03', pattern: 'chevron', ribbon: 'rgba(254, 243, 199, 0.74)' },
  { key: 'navy',     name: 'Admiral Navy',     a: '#1e40af', b: '#0f172a', pattern: 'stripes', ribbon: 'rgba(219, 234, 254, 0.74)' },
  { key: 'amethyst', name: 'Amethyst Glow',    a: '#a21caf', b: '#4a044e', pattern: 'none',    ribbon: 'rgba(250, 232, 255, 0.74)' },
];

interface Palette {
  a: string; b: string; pattern: Pattern; ribbon: string; edge: string;
  text: string; sub: string; line: string; band: string; frame: string; white: boolean;
}

const WHITE: Palette = {
  a: '#ffffff', b: '#e2e8f0', pattern: 'stripes', ribbon: 'rgba(226, 244, 240, 0.8)', edge: '#2f6f44',
  text: '#0f172a', sub: '#475569', line: 'rgba(15, 23, 42, 0.16)', band: '#f1f5f9', frame: '#cbd5e1', white: true,
};

/** Every card starts white; once the player is sold it takes the look the buying captain chose. */
export function paletteFor(d: CardData): Palette {
  if (d.state !== 'sold') return WHITE;
  const t = THEMES.find((x) => x.key === d.teamTheme) ?? THEMES[0]!;
  return {
    a: t.a, b: t.b, pattern: t.pattern, ribbon: t.ribbon, edge: t.b,
    text: '#ffffff', sub: 'rgba(255, 255, 255, 0.84)', line: 'rgba(255, 255, 255, 0.24)',
    band: '#f1f5f9', frame: 'rgba(226, 232, 240, 0.85)', white: false,
  };
}

function drawPattern(ctx: CanvasRenderingContext2D, kind: Pattern, w: number, h: number, white: boolean) {
  if (kind === 'none') return;
  ctx.save();
  ctx.strokeStyle = white ? 'rgba(15,23,42,0.06)' : 'rgba(255,255,255,0.10)';
  ctx.fillStyle = ctx.strokeStyle;
  ctx.lineWidth = 10;
  if (kind === 'stripes') {
    for (let x = -h; x < w + h; x += 38) {
      ctx.beginPath(); ctx.moveTo(x, h); ctx.lineTo(x + h, 0); ctx.stroke();
    }
  }
  if (kind === 'chevron') {
    for (let y = 0; y < h + 80; y += 46) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w / 2, y - 40); ctx.lineTo(w, y); ctx.stroke();
    }
  }
  if (kind === 'dots') {
    for (let y = 14; y < h; y += 28) {
      for (let x = ((y / 28) % 2) * 14; x < w; x += 28) {
        ctx.beginPath(); ctx.arc(x, y, 3.6, 0, Math.PI * 2); ctx.fill();
      }
    }
  }
  ctx.restore();
}

const AWARDS: Record<string, string> = {
  orange_cap: 'Orange Cap', purple_cap: 'Purple Cap', most_sixes: 'Most Sixes', best_strike_rate: 'Best Strike Rate',
  best_economy: 'Best Economy', best_fielder: 'Best Fielder', player_of_tournament: 'Player of the Tournament',
};
const ROLE: Record<string, string> = { batter: 'Batter', bowler: 'Bowler', allrounder: 'All-rounder', keeper: 'Wicketkeeper' };

/** The headline on the back of the card: the best thing we know about the player. */
export function badgeFor(d: CardData): string {
  if (d.state === 'sold' && d.teamName) return `Sold to ${d.teamName}`;
  const c = d.career;
  const award = c?.awards?.find((a: string) => a === 'player_of_tournament') ?? c?.awards?.[0];
  if (award && AWARDS[award]) return AWARDS[award];
  if (c?.titles > 0) return c.titles > 1 ? `${c.titles}× Champion` : 'Champion';
  if (c?.seasons > 0) return `${c.seasons} season${c.seasons > 1 ? 's' : ''} played`;
  return d.role && ROLE[d.role] ? ROLE[d.role] : 'New player';
}

const FONT = '"Barlow Condensed", "Arial Narrow", "Helvetica Neue", Arial, system-ui, sans-serif';
const f = (ctx: CanvasRenderingContext2D, size: number, weight = 800) => { ctx.font = `${weight} ${size}px ${FONT}`; };

/** Shrinks text until it fits, so a long team or player name never spills out of its box. */
function fitText(ctx: CanvasRenderingContext2D, text: string, maxW: number, size: number, weight = 800, min = 14) {
  let s = size;
  f(ctx, s, weight);
  while (ctx.measureText(text).width > maxW && s > min) { s -= 1; f(ctx, s, weight); }
  return s;
}

function coverImage(ctx: CanvasRenderingContext2D, img: HTMLImageElement, x: number, y: number, w: number, h: number) {
  const r = Math.max(w / img.width, h / img.height);
  const sw = w / r, sh = h / r;
  // Faces sit in the upper part of a portrait, so crop from the top rather than the middle.
  ctx.drawImage(img, (img.width - sw) / 2, (img.height - sh) * 0.25, sw, sh, x, y, w, h);
}

/** Soft bokeh green cricket-pitch background used on the front card and back photo frame. */
function drawBokehPitch(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) {
  ctx.save();
  const base = ctx.createLinearGradient(x, y, x, y + h);
  base.addColorStop(0, '#8fd4a8');
  base.addColorStop(0.48, '#56ac63');
  base.addColorStop(1, '#1e572f');
  ctx.fillStyle = base;
  ctx.fillRect(x, y, w, h);

  const glow1 = ctx.createRadialGradient(x + w * 0.30, y + h * 0.34, 0, x + w * 0.30, y + h * 0.34, w * 0.55);
  glow1.addColorStop(0, 'rgba(167, 243, 208, 0.48)');
  glow1.addColorStop(1, 'rgba(167, 243, 208, 0)');
  ctx.fillStyle = glow1;
  ctx.fillRect(x, y, w, h);

  const glow2 = ctx.createRadialGradient(x + w * 0.16, y + h * 0.12, 0, x + w * 0.16, y + h * 0.12, w * 0.38);
  glow2.addColorStop(0, 'rgba(255, 255, 255, 0.36)');
  glow2.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = glow2;
  ctx.fillRect(x, y, w, h);
  ctx.restore();
}

function drawPlayerPlaceholder(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, isBack: boolean) {
  ctx.save();
  if (isBack) {
    const cx = x + w / 2;
    const headR = Math.min(w, h) * 0.14;
    const bodyW = w * 0.26;
    const bodyH = h * 0.52;
    ctx.fillStyle = '#f0c49a';
    ctx.beginPath(); ctx.arc(cx, y + h - bodyH - headR - 14, headR, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.roundRect(cx - bodyW / 2, y + h - bodyH, bodyW, bodyH + 10, [14, 14, 0, 0]); ctx.fill();
  } else {
    const cx = x + w * 0.46;
    const headR = 64;
    const bodyW = 186;
    const shirtH = 300;
    const shortsH = 152;
    const shortsY = y + h - shortsH;
    const shirtY = shortsY - shirtH;
    ctx.fillStyle = '#f0c49a';
    ctx.beginPath(); ctx.arc(cx, shirtY - headR - 18, headR, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.roundRect(cx - bodyW / 2, shirtY, bodyW, shirtH + 6, [12, 12, 0, 0]); ctx.fill();
    ctx.fillStyle = '#163a70';
    ctx.fillRect(cx - bodyW / 2, shortsY, bodyW, shortsH);
  }
  ctx.restore();
}

const initials = (s: string) => s.split(/\s+/).filter(Boolean).slice(0, 3).map((w) => w[0]!.toUpperCase()).join('') || 'C';

function crest(ctx: CanvasRenderingContext2D, cx: number, cy: number, s: number, label: string, ink = '#1e293b') {
  ctx.save(); ctx.translate(cx, cy); ctx.scale(s, s);
  ctx.beginPath();
  ctx.moveTo(-40, -48); ctx.lineTo(40, -48); ctx.lineTo(40, 6);
  ctx.quadraticCurveTo(40, 40, 0, 56); ctx.quadraticCurveTo(-40, 40, -40, 6); ctx.closePath();
  ctx.fillStyle = '#ffffff'; ctx.shadowColor = 'rgba(0,0,0,0.28)'; ctx.shadowBlur = 10; ctx.fill(); ctx.shadowBlur = 0;
  ctx.lineWidth = 4.5; ctx.strokeStyle = ink; ctx.stroke();
  ctx.fillStyle = ink; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  const t = initials(label); f(ctx, t.length > 2 ? 26 : 34, 900); ctx.fillText(t, 0, -6);
  ctx.fillStyle = '#f59e0b'; ctx.beginPath(); ctx.arc(0, 26, 7.5, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

export function drawFront(ctx: CanvasRenderingContext2D, d: CardData, img: HTMLImageElement | null, ox = 0, oy = 0) {
  const P = paletteFor(d);
  const sx = CARD_W / 256;
  const sy = CARD_H / 358;

  ctx.save();
  ctx.translate(ox, oy);
  ctx.beginPath(); ctx.roundRect(0, 0, CARD_W, CARD_H, 32); ctx.clip();

  // 1. Bokeh green pitch background
  drawBokehPitch(ctx, 0, 0, CARD_W, CARD_H);

  // 2. Player photo or clean silhouette on the left/center
  if (img) {
    coverImage(ctx, img, 0, 0, CARD_W * 0.76, CARD_H);
  } else {
    drawPlayerPlaceholder(ctx, 0, 0, CARD_W * 0.72, CARD_H, false);
  }

  // 3. Gentle S-curve multi-layered sweep
  ctx.save();
  ctx.scale(sx, sy);

  // Soft backlight S-sweep
  ctx.beginPath();
  ctx.moveTo(82, 0);
  ctx.bezierCurveTo(150, 115, 88, 242, 144, 358);
  ctx.lineTo(162, 358);
  ctx.bezierCurveTo(112, 242, 174, 115, 106, 0);
  ctx.closePath();
  ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
  ctx.fill();

  // Tapered frosted primary S-swoosh
  ctx.beginPath();
  ctx.moveTo(108, 0);
  ctx.bezierCurveTo(176, 115, 114, 242, 164, 358);
  ctx.lineTo(175, 358);
  ctx.bezierCurveTo(132, 242, 194, 115, 126, 0);
  ctx.closePath();
  ctx.fillStyle = P.ribbon;
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(108, 0); ctx.bezierCurveTo(176, 115, 114, 242, 164, 358);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)'; ctx.lineWidth = 2; ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(126, 0); ctx.bezierCurveTo(194, 115, 132, 242, 175, 358);
  ctx.strokeStyle = 'rgba(15, 23, 42, 0.22)'; ctx.lineWidth = 1.25; ctx.stroke();

  // Metallic gold speed-line S-accent in the pitch gap
  ctx.beginPath();
  ctx.moveTo(136, 0); ctx.bezierCurveTo(203, 115, 141, 242, 183, 358);
  ctx.strokeStyle = 'rgba(251, 191, 36, 0.9)'; ctx.lineWidth = 2; ctx.stroke();

  // Main S-curved right name strip
  ctx.beginPath();
  ctx.moveTo(148, 0);
  ctx.bezierCurveTo(214, 115, 152, 242, 194, 358);
  ctx.lineTo(256, 358);
  ctx.lineTo(256, 0);
  ctx.closePath();
  const stripGrad = ctx.createLinearGradient(148, 0, 256, 358);
  stripGrad.addColorStop(0, P.a);
  stripGrad.addColorStop(1, P.b);
  ctx.fillStyle = stripGrad;
  ctx.fill();

  // Pattern & subtle diagonal sheen inside the S-curved right strip
  ctx.save();
  ctx.clip();
  ctx.scale(1 / sx, 1 / sy);
  drawPattern(ctx, P.pattern, CARD_W, CARD_H, P.white);
  ctx.scale(sx, sy);
  ctx.beginPath();
  ctx.moveTo(172, 0); ctx.lineTo(256, 140); ctx.lineTo(256, 220); ctx.lineTo(158, 55); ctx.closePath();
  ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
  ctx.fill();
  ctx.restore();

  // Strip edge & inner highlight
  ctx.beginPath();
  ctx.moveTo(148, 0); ctx.bezierCurveTo(214, 115, 152, 242, 194, 358);
  ctx.strokeStyle = P.edge; ctx.lineWidth = 2.5; ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(151, 0); ctx.bezierCurveTo(217, 115, 155, 242, 197, 358);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.6)'; ctx.lineWidth = 1.5; ctx.stroke();
  ctx.restore();

  // 4. Top-right crest
  crest(ctx, 524, 86, 0.92, d.tournamentName || 'CricketOS', '#1e293b');

  // 5. Vertical uppercase player name on the right strip
  ctx.save();
  ctx.translate(546, CARD_H - 42);
  ctx.rotate(-Math.PI / 2);
  ctx.fillStyle = P.text;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  const name = d.name.toUpperCase();
  const size = fitText(ctx, name, CARD_H - 270, 74, 900, 28);
  f(ctx, size, 900);
  (ctx as any).letterSpacing = '2px';
  ctx.shadowColor = P.white ? 'transparent' : 'rgba(0,0,0,0.3)';
  ctx.shadowBlur = 6;
  ctx.fillText(name, 0, 0);
  ctx.restore();

  // 6. Bottom-left dark CRICKETOS pill
  ctx.save();
  ctx.fillStyle = 'rgba(9, 9, 11, 0.9)';
  ctx.beginPath(); ctx.roundRect(26, CARD_H - 68, 166, 42, 10); ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  f(ctx, 26, 800);
  ctx.fillText('CRICKETOS', 109, CARD_H - 46);
  ctx.restore();

  // 7. Top-left gold SOLD FOR badge
  if (d.state === 'sold' && d.price != null) {
    ctx.save();
    ctx.fillStyle = '#fbbf24';
    ctx.shadowColor = 'rgba(0,0,0,0.28)'; ctx.shadowBlur = 10;
    ctx.beginPath(); ctx.roundRect(26, 26, 148, 76, 14); ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#0f172a';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    f(ctx, 18, 800); ctx.fillText('SOLD FOR', 100, 48);
    f(ctx, 38, 900); ctx.fillText(String(d.price), 100, 78);
    ctx.restore();
  }

  // 8. Glossy inner bevel border
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
  ctx.lineWidth = 4;
  ctx.beginPath(); ctx.roundRect(2, 2, CARD_W - 4, CARD_H - 4, 30); ctx.stroke();

  ctx.restore();
}

export function drawBack(ctx: CanvasRenderingContext2D, d: CardData, img: HTMLImageElement | null, ox = 0, oy = 0) {
  const P = paletteFor(d);
  ctx.save();
  ctx.translate(ox, oy);
  ctx.beginPath(); ctx.roundRect(0, 0, CARD_W, CARD_H, 32); ctx.clip();

  // Background gradient + pattern
  const g = ctx.createLinearGradient(0, 0, 0, CARD_H);
  g.addColorStop(0, P.a); g.addColorStop(1, P.b);
  ctx.fillStyle = g; ctx.fillRect(0, 0, CARD_W, CARD_H);
  drawPattern(ctx, P.pattern, CARD_W, CARD_H, P.white);

  // Subtle inner frame
  ctx.strokeStyle = P.white ? 'rgba(15, 23, 42, 0.14)' : 'rgba(255, 255, 255, 0.35)';
  ctx.lineWidth = 3;
  ctx.beginPath(); ctx.roundRect(14, 14, CARD_W - 28, CARD_H - 28, 22); ctx.stroke();

  // Photo window
  const px = 42, py = 74, pw = CARD_W - 84, ph = 330;
  ctx.fillStyle = P.frame;
  ctx.fillRect(px - 10, py - 10, pw + 20, ph + 20);
  ctx.save();
  ctx.beginPath(); ctx.rect(px, py, pw, ph); ctx.clip();
  drawBokehPitch(ctx, px, py, pw, ph);
  if (img) coverImage(ctx, img, px, py, pw, ph);
  else drawPlayerPlaceholder(ctx, px, py, pw, ph, true);
  ctx.restore();

  // Overlapping crest top-right of photo
  crest(ctx, CARD_W - 64, py + 4, 0.78, d.tournamentName || 'CricketOS', '#1e293b');

  // Top-left dark name bar
  ctx.fillStyle = '#18181b';
  const tagW = Math.min(CARD_W - 180, Math.max(210, 72 + d.name.length * 16));
  ctx.fillRect(0, 26, tagW, 46);
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  fitText(ctx, d.name.toUpperCase(), tagW - 44, 28, 800, 16);
  ctx.fillText(d.name.toUpperCase(), 28, 50, tagW - 44);

  // Badge band
  const by = py + ph + 26;
  ctx.fillStyle = P.band;
  ctx.fillRect(px - 10, by, pw + 20, 56);
  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 2.5;
  ctx.strokeRect(px - 10, by, pw + 20, 56);
  ctx.fillStyle = '#0f172a';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const badge = badgeFor(d).toUpperCase();
  fitText(ctx, badge, pw - 20, 32, 900, 18);
  ctx.fillText(badge, CARD_W / 2, by + 29, pw - 20);

  // Two-column stats block:
  // Left (Batting): INN, BAT, SR, 4s/6s, BEST
  // Right (Bowling): BOWL, WICKETS, ECON, BEST FIGURES
  const s = statsFor(d.career);
  const batRows: [string, string][] = [
    ['INN', s.inn],
    ['BAT', s.bat],
    ['SR', s.sr],
    ['4s/6s', s.foursSixes],
    ['BEST', s.best],
  ];
  const bowlRows: [string, string][] = [
    ['BOWL', s.bowl],
    ['WICKETS', s.wickets],
    ['ECON', s.econ],
    ['BEST FIGURES', s.bestFigures],
  ];

  const statsTop = by + 76;
  const rowH = 54;
  const colMid = CARD_W / 2;
  const leftX = 42;
  const leftRightX = colMid - 20;
  const rightLeftX = colMid + 20;
  const rightX = CARD_W - 42;

  // Vertical column divider
  ctx.strokeStyle = P.line;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(colMid, statsTop - 12);
  ctx.lineTo(colMid, statsTop + rowH * 4 + 22);
  ctx.stroke();

  // Left column: Batting
  batRows.forEach(([label, val], i) => {
    const y = statsTop + i * rowH + 10;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillStyle = P.text;
    fitText(ctx, val, 118, 32, 900, 20);
    ctx.fillText(val, leftX, y);

    ctx.textAlign = 'right';
    ctx.fillStyle = P.sub;
    f(ctx, 20, 800);
    ctx.fillText(label, leftRightX, y);

    if (i < batRows.length - 1) {
      ctx.strokeStyle = P.line;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(leftX, y + 26);
      ctx.lineTo(leftRightX, y + 26);
      ctx.stroke();
    }
  });

  // Right column: Bowling
  bowlRows.forEach(([label, val], i) => {
    const y = statsTop + i * rowH + 10;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillStyle = P.sub;
    if (label === 'BEST FIGURES') {
      f(ctx, 17, 800);
      ctx.fillText('BEST', rightLeftX, y - 9);
      ctx.fillText('FIGURES', rightLeftX, y + 10);
    } else {
      f(ctx, 20, 800);
      ctx.fillText(label, rightLeftX, y);
    }

    ctx.textAlign = 'right';
    ctx.fillStyle = P.text;
    fitText(ctx, val, 110, 32, 900, 20);
    ctx.fillText(val, rightX, y);

    if (i < bowlRows.length - 1) {
      ctx.strokeStyle = P.line;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(rightLeftX, y + 26);
      ctx.lineTo(rightX, y + 26);
      ctx.stroke();
    }
  });

  if (!d.career) {
    ctx.fillStyle = P.sub;
    ctx.textAlign = 'center';
    f(ctx, 17, 700);
    ctx.fillText('NO EARLIER RECORDS ON CRICKETOS', CARD_W / 2, CARD_H - 58);
  }
  ctx.fillStyle = P.sub;
  ctx.textAlign = 'center';
  f(ctx, 20, 800);
  ctx.fillText('CRICKETOS', CARD_W / 2, CARD_H - 30);

  ctx.restore();
}

export function loadImage(src?: string | null): Promise<HTMLImageElement | null> {
  if (!src) return Promise.resolve(null);
  return new Promise((res) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = src; });
}

export type CardSide = 'front' | 'back' | 'pair';

export async function renderPlayerCard(d: CardData, side: CardSide = 'pair'): Promise<HTMLCanvasElement> {
  const img = await loadImage(d.photo);
  const gap = 40, pad = 30;
  const w = side === 'pair' ? CARD_W * 2 + gap + pad * 2 : CARD_W + pad * 2, h = CARD_H + pad * 2;
  const canvas = Object.assign(document.createElement('canvas'), { width: w, height: h });
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas is not available in this browser');
  const bg = ctx.createLinearGradient(0, 0, w, h);
  bg.addColorStop(0, '#0f172a'); bg.addColorStop(1, '#020617');
  ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);
  if (side !== 'back') drawFront(ctx, d, img, pad, pad);
  if (side !== 'front') drawBack(ctx, d, img, side === 'pair' ? pad + CARD_W + gap : pad, pad);
  return canvas;
}

export const playerCardBlob = async (d: CardData, side: CardSide = 'pair'): Promise<Blob> => {
  const c = await renderPlayerCard(d, side);
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('Could not create the image'))), 'image/png'));
};

/**
 * Shrinks a chosen picture to a card-sized JPEG (3:4, 420 wide) so it stays well under the upload limit,
 * whatever the phone camera produced.
 */
export async function photoToDataUrl(file: File): Promise<string> {
  if (!/^image\//.test(file.type)) throw new Error('Choose an image file');
  const bmp = await createImageBitmap(file);
  const W = 420, H = 560;
  const canvas = Object.assign(document.createElement('canvas'), { width: W, height: H });
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas is not available in this browser');
  const r = Math.max(W / bmp.width, H / bmp.height);
  const sw = W / r, sh = H / r;
  ctx.drawImage(bmp, (bmp.width - sw) / 2, (bmp.height - sh) * 0.25, sw, sh, 0, 0, W, H);
  for (const q of [0.82, 0.7, 0.55, 0.4]) {
    const url = canvas.toDataURL('image/jpeg', q);
    if (url.length <= 140_000) return url;
  }
  throw new Error('That picture is too detailed to shrink enough. Try another.');
}
