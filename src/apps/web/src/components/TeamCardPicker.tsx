import { useEffect, useState } from 'react';
import { api } from '../api';
import { THEMES, renderPlayerCard } from '../playerCard';
import { Modal, ghostBtn, primaryBtn } from './ui';

/** A captain (or the organizer) chooses the look every card of their team takes once a player is bought. One look per team. */
export function TeamCardPicker({ auctionId, team, teams, onClose, onChanged }: { auctionId: string; team: { id: string; name: string; cardTheme: string | null }; teams: { id: string; name: string; cardTheme: string | null }[]; onClose: () => void; onChanged: () => void }) {
  const [sel, setSel] = useState<string | null>(team.cardTheme);
  const [side, setSide] = useState<'front' | 'back'>('front');
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const takenBy = (key: string) => teams.find((t) => t.id !== team.id && t.cardTheme === key);

  // Preview: how a bought player's card will look. Without a choice it is still white.
  useEffect(() => {
    let dead = false; let made = '';
    renderPlayerCard({
      name: 'Your player',
      tournamentName: team.name,
      state: sel ? 'sold' : 'pending',
      teamName: team.name,
      price: 240,
      teamTheme: sel,
      career: {
        matches: 12,
        battingInnings: 12,
        runs: 420,
        strikeRate: 138,
        fours: 38,
        sixes: 14,
        highScore: 89,
        bowlingInnings: 10,
        wickets: 14,
        economy: 7.2,
        bestBowling: { wickets: 3, runs: 21 },
      },
    }, side)
      .then((c) => c.toBlob((b) => { if (b && !dead) { made = URL.createObjectURL(b); setUrl(made); } }, 'image/png'));
    return () => { dead = true; if (made) URL.revokeObjectURL(made); };
  }, [sel, side, team.name]);

  async function save() {
    setBusy(true); setErr('');
    try { await api(`/auctions/${auctionId}/teams/${team.id}/card-theme`, { method: 'PUT', body: { theme: sel } }); onChanged(); onClose(); }
    catch (x) { setErr((x as Error).message); onChanged(); } finally { setBusy(false); }
  }

  return (
    <Modal title={`${team.name} · card look (${THEMES.length} cards)`} onClose={onClose}>
      <p className="mb-3 text-sm text-slate-400">Every player starts with a white card. When you buy a player, their card turns into the look you pick here. Each team has its own look.</p>
      <div className="grid grid-cols-[1fr_auto] gap-3">
        <div className="grid max-h-[340px] grid-cols-3 gap-2 overflow-y-auto pr-1" role="radiogroup" aria-label="Card look">
          {THEMES.map((t) => {
            const other = takenBy(t.key);
            return (
              <button key={t.key} role="radio" aria-checked={sel === t.key} disabled={!!other} onClick={() => setSel(t.key)}
                className={`rounded-xl border p-1.5 text-left text-xs transition disabled:cursor-not-allowed disabled:opacity-40 ${sel === t.key ? 'border-emerald-400 ring-2 ring-emerald-400' : 'border-slate-700 hover:border-slate-500'}`}>
                <span className="block h-10 rounded-lg" style={{ background: `linear-gradient(135deg, ${t.a}, ${t.b})` }} />
                <span className="mt-1 block truncate font-medium">{t.name}</span>
                <span className="block truncate text-[10px] text-slate-400">{other ? other.name : t.pattern === 'none' ? 'plain' : t.pattern}</span>
              </button>
            );
          })}
        </div>
        <div className="flex flex-col items-center gap-2 self-start">
          <div className="w-32 overflow-hidden rounded-xl bg-slate-950" style={{ aspectRatio: '660 / 900' }}>{url && <img src={url} alt="Preview of your card" className="h-full w-full" />}</div>
          <div className="flex gap-1">
            <button type="button" onClick={() => setSide('front')} className={`rounded-md px-2 py-1 text-[11px] font-medium ${side === 'front' ? 'bg-emerald-600 text-white' : 'bg-slate-800 text-slate-300'}`}>Front</button>
            <button type="button" onClick={() => setSide('back')} className={`rounded-md px-2 py-1 text-[11px] font-medium ${side === 'back' ? 'bg-emerald-600 text-white' : 'bg-slate-800 text-slate-300'}`}>Back</button>
          </div>
        </div>
      </div>
      {err && <p role="alert" className="mt-3 text-sm text-red-400">{err}</p>}
      <div className="mt-4 flex gap-2">
        <button className={primaryBtn + ' flex-1'} disabled={busy || sel === team.cardTheme} onClick={save}>{busy ? 'Saving…' : 'Save card look'}</button>
        <button className={ghostBtn} onClick={onClose}>Cancel</button>
      </div>
    </Modal>
  );
}
