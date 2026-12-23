import { ChangeEvent, useState } from 'react';
import readXlsxFile from 'read-excel-file';
import { api } from '../api';
import { Card, Chip, ghostBtn, inputCls, primaryBtn } from './ui';

export const CATEGORIES = [
  { key: 'marquee', title: 'Marquee' },
  { key: 'set1', title: 'Set 1' },
  { key: 'set2', title: 'Set 2' },
] as const;
type Key = (typeof CATEGORIES)[number]['key'];
interface Row { name: string; age: number; category: Key }

const catKey = (raw: unknown): Key | null => {
  const k = String(raw ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
  return k === 'marquee' || k === 'set1' || k === 'set2' ? k : null;
};

/** Turns the sheet's rows into players, collecting readable problems instead of failing on the first. */
function parseRows(rows: unknown[][]): { players: Row[]; problems: string[] } {
  const problems: string[] = [];
  const header = (rows[0] ?? []).map((c) => String(c ?? '').toLowerCase().trim());
  const col = (...needles: string[]) => header.findIndex((h) => needles.some((n) => h.includes(n)));
  const [ni, ai, ci] = [col('name', 'player'), col('age'), col('categ', 'set', 'group')];
  if (ni < 0 || ai < 0 || ci < 0) return { players: [], problems: ['The first row must have the headings Name, Age and Category. Download the template to see the layout.'] };
  const players: Row[] = [];
  const seen = new Set<string>();
  rows.slice(1).forEach((r, i) => {
    if (r.every((c) => c === null || c === '' || c === undefined)) return; // blank line
    const line = i + 2;
    const name = String(r[ni] ?? '').trim();
    const age = Number(r[ai]);
    const category = catKey(r[ci]);
    if (!name) return void problems.push(`Row ${line}: name is missing`);
    if (!Number.isInteger(age) || age < 5 || age > 80) return void problems.push(`Row ${line} (${name}): age must be a whole number`);
    if (!category) return void problems.push(`Row ${line} (${name}): category must be Marquee, Set 1 or Set 2`);
    const dup = `${name.toLowerCase()}|${age}`;
    if (seen.has(dup)) return void problems.push(`Row ${line}: ${name} (${age}) is listed twice`);
    seen.add(dup);
    players.push({ name, age, category });
  });
  if (!players.length && !problems.length) problems.push('No players found in the sheet');
  return { players, problems };
}

export function PlayerSheet({ tid, summary, onDone }: { tid: string; summary: any; onDone: () => void }) {
  const [fileName, setFileName] = useState('');
  const [parsed, setParsed] = useState<{ players: Row[]; problems: string[] } | null>(null);
  const [bases, setBases] = useState<Record<Key, string>>({ marquee: String(summary.baseBids.marquee), set1: String(summary.baseBids.set1), set2: String(summary.baseBids.set2) });
  const [purse, setPurse] = useState(String(summary.initialPurse));
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [matched, setMatched] = useState<number | null>(null);
  const [noHistory, setNoHistory] = useState<string[]>([]);
  const [ambiguous, setAmbiguous] = useState<string[]>([]);

  async function pick(e: ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    setErr(''); setParsed(null);
    if (!f) return;
    setFileName(f.name);
    if (!/\.xlsx$/i.test(f.name)) return setErr('Please choose an Excel .xlsx file');
    try { setParsed(parseRows((await readXlsxFile(f)) as unknown[][])); } catch { setErr('Could not read that file. Make sure it is a valid .xlsx workbook.'); }
  }
  const counts = (k: Key) => parsed?.players.filter((p) => p.category === k).length ?? 0;

  async function upload() {
    if (!parsed?.players.length || parsed.problems.length) return;
    const baseBids = {} as Record<Key, number>;
    for (const c of CATEGORIES) {
      const n = Number(bases[c.key]);
      if (!Number.isInteger(n) || n <= 0) return setErr(`Enter a whole-number base bid for ${c.title}`);
      baseBids[c.key] = n;
    }
    const initialPurse = Number(purse);
    if (!Number.isInteger(initialPurse) || initialPurse <= 0) return setErr('Enter a whole-number purse for each team');
    setBusy(true); setErr('');
    try {
      const r = await api(`/tournaments/${tid}/auction/players`, { body: { players: parsed.players, baseBids, initialPurse } });
      setMatched(r.data.withHistory ?? 0); setNoHistory(r.data.withoutHistory ?? []); setAmbiguous(r.data.ambiguous ?? []); setParsed(null); setFileName(''); onDone();
    } catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
  }

  const numCls = inputCls + ' w-24 text-center [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none';
  return (
    <Card className="space-y-4 p-4 text-sm">
      <div>
        <p className="font-semibold">Player list</p>
        {summary.total ? (
          <p className="mt-1 text-slate-300">{summary.total} players uploaded: {CATEGORIES.map((c) => `${c.title} ${summary.byCategory[c.key] ?? 0}`).join(' · ')}. Upload again to replace the list.</p>
        ) : <p className="mt-1 text-slate-400">Share an Excel sheet with each player’s name, age and category (Marquee, Set 1 or Set 2).</p>}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <label className={ghostBtn + ' cursor-pointer'}>
          {fileName || 'Choose Excel sheet (.xlsx)'}
          <input type="file" accept=".xlsx" className="sr-only" onChange={pick} aria-label="Player sheet" />
        </label>
        <a className="text-xs text-emerald-300 underline" href="/player-sheet-template.xlsx" download>Download template</a>
      </div>

      {parsed && (
        <div className="space-y-3">
          {parsed.problems.length > 0 && (
            <div role="alert" className="rounded-xl border border-red-900 bg-red-950/40 p-3 text-red-200">
              <p className="font-medium">Fix these in the sheet and choose it again:</p>
              <ul className="mt-1 list-disc pl-5">{parsed.problems.slice(0, 6).map((p) => <li key={p}>{p}</li>)}</ul>
              {parsed.problems.length > 6 && <p className="mt-1 text-xs">…and {parsed.problems.length - 6} more.</p>}
            </div>
          )}
          {parsed.players.length > 0 && !parsed.problems.length && (
            <>
              <div className="flex flex-wrap gap-1.5"><Chip tone="emerald">{parsed.players.length} players</Chip>{CATEGORIES.map((c) => <Chip key={c.key}>{c.title}: {counts(c.key)}</Chip>)}</div>
              <div>
                <p className="mb-1.5 font-medium">Base bid per category</p>
                <p className="mb-2 text-xs text-slate-500">The first bid on a player is the base bid. Every bid after that goes up by 10.</p>
                <div className="flex flex-wrap gap-3">
                  {CATEGORIES.map((c) => (
                    <label key={c.key} className="text-xs text-slate-400">{c.title}<input type="number" min={1} step={1} className={numCls + ' mt-1 block'} value={bases[c.key]} onChange={(e) => setBases((p) => ({ ...p, [c.key]: e.target.value }))} /></label>
                  ))}
                  <label className="text-xs text-slate-400">Purse per team<input type="number" min={1} step={1} className={numCls + ' mt-1 block !w-28'} value={purse} onChange={(e) => setPurse(e.target.value)} /></label>
                </div>
              </div>
              <button className={primaryBtn} disabled={busy} onClick={upload}>{busy ? 'Uploading…' : summary.total ? 'Replace player list' : 'Upload player list'}</button>
            </>
          )}
        </div>
      )}
      {matched !== null && (
        <div role="status" className="space-y-2">
          <p className="text-emerald-300">{matched} of {summary.total || 'these'} players matched records from earlier seasons (matched by name). Captains see their past seasons, awards and titles while the player is on the block.</p>
          {noHistory.length > 0 && <details className="text-xs text-slate-400"><summary className="cursor-pointer">{noHistory.length} new player{noHistory.length === 1 ? '' : 's'} with no earlier record</summary><p className="mt-1">{noHistory.join(', ')}. If one of them has played before, check the spelling in the sheet matches the earlier season.</p></details>}
          {ambiguous.length > 0 && <p className="rounded-lg border border-amber-800 bg-amber-950/40 p-2 text-xs text-amber-200">{ambiguous.join(', ')}: more than one earlier player has this name, so the one with the most seasons was linked. Use the full name in the sheet to be sure.</p>}
        </div>
      )}
      {err && <p role="alert" className="text-red-400">{err}</p>}
    </Card>
  );
}
