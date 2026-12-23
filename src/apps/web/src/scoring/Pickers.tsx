import { ReactNode, useMemo, useState } from 'react';
import { Modal, inputCls } from '../components/ui';
import { label } from '../hooks';

export interface Pickable { id: string; name: string; role?: string | null; note?: string; disabled?: boolean }

/** Searchable single-choice player list. Used for batters, bowlers and fielders. */
export function PlayerPicker({ title, players, onPick, onClose, hint, allowNone }: { title: string; players: Pickable[]; onPick: (id: string) => void; onClose: () => void; hint?: ReactNode; allowNone?: string }) {
  const [q, setQ] = useState('');
  const list = useMemo(() => players.filter((p) => p.name.toLowerCase().includes(q.trim().toLowerCase())), [players, q]);
  return (
    <Modal title={title} onClose={onClose}>
      {hint && <p className="mb-3 text-sm text-slate-400">{hint}</p>}
      {players.length > 7 && <input className={inputCls + ' mb-3'} placeholder="Search players" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search players" />}
      <ul className="space-y-1.5">
        {allowNone && <li><button className="w-full rounded-xl border border-dashed border-slate-700 px-4 py-3 text-left text-sm text-slate-300 hover:bg-slate-800" onClick={() => onPick('')}>{allowNone}</button></li>}
        {list.map((p) => (
          <li key={p.id}>
            <button disabled={p.disabled} onClick={() => onPick(p.id)} className="flex w-full items-center justify-between gap-3 rounded-xl bg-slate-950 px-4 py-3 text-left transition enabled:hover:bg-slate-800 disabled:opacity-40">
              <span><span className="font-medium">{p.name}</span>{p.role && <span className="ml-2 text-xs text-slate-500">{label(p.role)}</span>}</span>
              {p.note && <span className="text-xs text-slate-400">{p.note}</span>}
            </button>
          </li>
        ))}
        {!list.length && <li className="py-6 text-center text-sm text-slate-500">No players found</li>}
      </ul>
    </Modal>
  );
}

export const DISMISSALS = [
  { v: 'bowled', t: 'Bowled' }, { v: 'caught', t: 'Caught' }, { v: 'caught_and_bowled', t: 'Caught & bowled' }, { v: 'lbw', t: 'LBW' },
  { v: 'run_out', t: 'Run out' }, { v: 'stumped', t: 'Stumped' }, { v: 'hit_wicket', t: 'Hit wicket' }, { v: 'obstructing_field', t: 'Obstructing field' }, { v: 'retired_out', t: 'Retired out' },
] as const;
