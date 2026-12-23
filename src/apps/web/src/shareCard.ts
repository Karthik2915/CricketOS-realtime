/** Draws a share card (PNG) in the browser: no server or library needed, and it works offline once the page is open. */
export interface CardRow { left: string; right?: string; strong?: boolean }
export interface CardSpec {
  kicker: string;      // small line on top, e.g. the tournament name
  title: string;       // big heading
  rows?: CardRow[];    // score lines or table rows
  highlight?: string;  // the result / champion line, drawn in a pill
  note?: string;       // one more line under the pill
  footer?: string;
}

const W = 1080, H = 1080;

function wrap(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const out: string[] = [];
  let line = '';
  for (const word of text.split(/\s+/)) {
    const test = line ? `${line} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && line) { out.push(line); line = word; } else line = test;
  }
  if (line) out.push(line);
  return out;
}

export function drawCard(ctx: CanvasRenderingContext2D, c: CardSpec) {
  const g = ctx.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, '#020617'); g.addColorStop(1, '#064e3b');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#10b981'; ctx.fillRect(0, 0, W, 14);
  const font = (size: number, weight = 600) => { ctx.font = `${weight} ${size}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`; };
  const pad = 80; let y = 130;

  font(34, 700); ctx.fillStyle = '#6ee7b7'; ctx.textBaseline = 'alphabetic';
  for (const l of wrap(ctx, c.kicker.toUpperCase(), W - pad * 2).slice(0, 2)) { ctx.fillText(l, pad, y); y += 46; }
  y += 30;

  font(78, 800); ctx.fillStyle = '#f8fafc';
  for (const l of wrap(ctx, c.title, W - pad * 2).slice(0, 3)) { ctx.fillText(l, pad, y); y += 92; }
  y += 24;

  for (const r of (c.rows ?? []).slice(0, 8)) {
    font(r.strong ? 52 : 46, r.strong ? 800 : 600); ctx.fillStyle = r.strong ? '#6ee7b7' : '#e2e8f0';
    ctx.textAlign = 'left'; ctx.fillText(r.left, pad, y, r.right ? W - pad * 2 - 300 : W - pad * 2);
    if (r.right) { ctx.textAlign = 'right'; ctx.fillText(r.right, W - pad, y); ctx.textAlign = 'left'; }
    y += 74;
  }

  if (c.highlight) {
    y += 10; font(46, 800);
    const lines = wrap(ctx, c.highlight, W - pad * 2 - 80).slice(0, 3);
    const h = lines.length * 60 + 50;
    ctx.fillStyle = '#065f46'; ctx.beginPath(); ctx.roundRect(pad, y - 20, W - pad * 2, h, 28); ctx.fill();
    ctx.fillStyle = '#ecfdf5';
    lines.forEach((l, i) => ctx.fillText(l, pad + 40, y + 36 + i * 60));
    y += h + 20;
  }
  if (c.note) { font(38, 600); ctx.fillStyle = '#fcd34d'; for (const l of wrap(ctx, c.note, W - pad * 2).slice(0, 2)) { ctx.fillText(l, pad, y + 40); y += 52; } }

  font(30, 600); ctx.fillStyle = '#94a3b8'; ctx.fillText(c.footer ?? 'CricketOS', pad, H - 70);
}

export function renderCard(c: CardSpec): Promise<Blob> {
  const canvas = Object.assign(document.createElement('canvas'), { width: W, height: H });
  const ctx = canvas.getContext('2d');
  if (!ctx) return Promise.reject(new Error('Canvas is not available in this browser'));
  drawCard(ctx, c);
  return new Promise((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('Could not create the image'))), 'image/png'));
}
