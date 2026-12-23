import { FormEvent, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api';
import { Card, PageTitle, ghostBtn, inputCls, primaryBtn } from '../components/ui';
import { label } from '../hooks';

const CATEGORIES = ['open', 'corporate', 'community', 'school', 'other', 'series', 'college', 'university'];
const BALLS = ['tennis', 'leather', 'other'];
const PITCHES = ['rough', 'cement', 'turf', 'astroturf', 'matting'];
const FORMATS = [
  { v: 'limited_overs', t: 'Limited Overs', d: 'Standard 6-ball overs' },
  { v: 'box_cricket', t: 'Box / Turf Cricket', d: 'Custom player counts & rules' },
  { v: 'pair_cricket', t: 'Pair Cricket', d: 'Batting pairs' },
  { v: 'test', t: 'Test Match', d: 'Multi-innings, draws' },
  { v: 'the_hundred', t: 'The Hundred', d: '100 balls, 5-ball sets' },
];
/** Today as YYYY-MM-DD in the user's local timezone (what <input type=date> expects). */
const todayStr = () => new Date().toLocaleDateString('en-CA');
const STEPS = ['Identity', 'Dates & category', 'Ball, pitch & format', 'Options'];

const Field = ({ id, text, hint, children }: { id: string; text: string; hint?: string; children: React.ReactNode }) => (
  <div><label htmlFor={id} className="mb-1.5 block text-sm font-medium">{text}</label>{children}{hint && <p className="mt-1 text-xs text-slate-500">{hint}</p>}</div>
);
const Pills = ({ options, value, onChange }: { options: string[]; value: string; onChange: (v: string) => void }) => (
  <div className="flex flex-wrap gap-2" role="radiogroup">{options.map((o) => (
    <button type="button" role="radio" aria-checked={value === o} key={o} onClick={() => onChange(o)} className={`rounded-full border px-4 py-2 text-sm transition ${value === o ? 'border-emerald-500 bg-emerald-950 text-emerald-300' : 'border-slate-700 hover:bg-slate-800'}`}>{label(o)}</button>
  ))}</div>
);

export function CreateTournament() {
  const nav = useNavigate();
  const [step, setStep] = useState(0);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [f, setF] = useState({
    name: '', city: '', ground: '', organizerName: '', organizerContact: '', description: '',
    startDate: todayStr(), endDate: todayStr(), captainCount: '', timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Kolkata', category: 'open',
    ballType: 'tennis', pitchType: 'turf', format: 'limited_overs', oversPerInnings: '20', auctionEnabled: false, visibility: 'public', freeHitOnNoBall: false,
  });
  const set = (k: string, v: unknown) => setF((p) => ({ ...p, [k]: v }));
  const txt = (k: keyof typeof f) => ({ id: k, value: f[k] as string, onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => set(k, e.target.value), className: inputCls });

  const usesOvers = ['limited_overs', 'box_cricket', 'pair_cricket'].includes(f.format);

  function problem(s: number): string {
    if (s === 0) {
      if (!f.name.trim()) return 'Tournament name is required';
      if (!f.city.trim()) return 'City is required';
      if (!f.ground.trim()) return 'Ground or primary venue is required';
      if (!f.organizerName.trim()) return 'Organizer name is required';
      if (f.organizerContact.trim().length < 5) return 'A valid organizer contact number is required';
    }
    if (s === 2 && usesOvers) {
      const n = Number(f.oversPerInnings);
      if (!Number.isInteger(n) || n < 1 || n > 100) return 'Enter overs per innings as a whole number from 1 to 100';
    }
    if (s === 1) {
      const today = todayStr();
      if (f.startDate && f.startDate < today) return 'The start date cannot be before today';
      if (f.endDate && f.endDate < today) return 'The end date cannot be before today';
      if (f.startDate && f.endDate && f.endDate < f.startDate) return 'The end date is before the start date';
    }
    if (s === 3 && f.auctionEnabled) {
      const n = Number(f.captainCount);
      if (!Number.isInteger(n) || n < 2 || n > 32) return 'Enter how many captains will join (2 to 32)';
    }
    return '';
  }
  const next = () => { const p = problem(step); setErr(p); if (!p) setStep(step + 1); };

  async function submit(status: 'draft' | 'active', e?: FormEvent) {
    e?.preventDefault();
    for (let s = 0; s < STEPS.length; s++) { const p = problem(s); if (p) { setErr(p); setStep(s); return; } }
    setBusy(true); setErr('');
    try {
      const body: Record<string, unknown> = { ...f, status };
      for (const k of ['startDate', 'endDate', 'description']) if (!body[k]) delete body[k];
      if (f.auctionEnabled) body.captainCount = Number(f.captainCount); else delete body.captainCount;
      if (usesOvers) body.oversPerInnings = Number(f.oversPerInnings); else delete body.oversPerInnings;
      const r = await api('/tournaments', { body });
      nav(`/tournaments/${r.data._id ?? r.data.id}`);
    } catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
  }

  return (
    <div className="mx-auto max-w-2xl">
      <PageTitle title="Add a Tournament or Series" sub="You’ll become the organizer. You can invite captains, scorers and umpires afterwards." />
      <ol className="mb-5 flex gap-2" aria-label="Progress">{STEPS.map((s, i) => (
        <li key={s} className="flex-1"><div className={`h-1.5 rounded-full ${i <= step ? 'bg-emerald-500' : 'bg-slate-800'}`} /><span className={`mt-1 block text-[11px] ${i === step ? 'text-emerald-300' : 'text-slate-500'}`}>{i + 1}. {s}</span></li>
      ))}</ol>
      <Card className="p-5">
        <form onSubmit={(e) => submit('active', e)} className="space-y-4" noValidate>
          {step === 0 && <>
            <Field id="name" text="Tournament or series name *"><input {...txt('name')} placeholder="e.g. Chennai Premier League" /></Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field id="city" text="City *"><input {...txt('city')} /></Field>
              <Field id="ground" text="Ground / primary venue *"><input {...txt('ground')} /></Field>
              <Field id="organizerName" text="Organizer name *"><input {...txt('organizerName')} /></Field>
              <Field id="organizerContact" text="Organizer contact number *" hint="Private. Only shown to you and people you authorize."><input {...txt('organizerContact')} inputMode="tel" /></Field>
            </div>
            <Field id="description" text="Description"><textarea {...txt('description')} rows={3} /></Field>
          </>}
          {step === 1 && <>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field id="startDate" text="Start date" hint="Defaults to today. Earlier dates aren’t allowed.">
                <input id="startDate" type="date" className={inputCls} value={f.startDate} min={todayStr()} onChange={(e) => { setErr(''); const v = e.target.value; setF((p) => ({ ...p, startDate: v, endDate: p.endDate < v ? v : p.endDate })); }} />
              </Field>
              <Field id="endDate" text="End date">
                <input id="endDate" type="date" className={inputCls} value={f.endDate} min={f.startDate > todayStr() ? f.startDate : todayStr()} onChange={(e) => { setErr(''); set('endDate', e.target.value); }} />
              </Field>
            </div>
            <Field id="timezone" text="Timezone"><input {...txt('timezone')} /></Field>
            <div><p className="mb-1.5 text-sm font-medium">Category</p><Pills options={CATEGORIES} value={f.category} onChange={(v) => set('category', v)} /></div>
          </>}
          {step === 2 && <>
            <div><p className="mb-1.5 text-sm font-medium">Ball type</p><Pills options={BALLS} value={f.ballType} onChange={(v) => set('ballType', v)} /></div>
            <div><p className="mb-1.5 text-sm font-medium">Pitch type</p><Pills options={PITCHES} value={f.pitchType} onChange={(v) => set('pitchType', v)} /></div>
            <div><p className="mb-1.5 text-sm font-medium">Match format</p>
              <div className="grid gap-2 sm:grid-cols-2" role="radiogroup">{FORMATS.map((o) => (
                <button type="button" role="radio" aria-checked={f.format === o.v} key={o.v} onClick={() => set('format', o.v)} className={`rounded-xl border p-3 text-left transition ${f.format === o.v ? 'border-emerald-500 bg-emerald-950' : 'border-slate-700 hover:bg-slate-800'}`}>
                  <span className="block font-semibold">{o.t}</span><span className="text-xs text-slate-400">{o.d}</span></button>
              ))}</div>
              {usesOvers && (
                <div className="mt-4">
                  <Field id="oversPerInnings" text="Overs per innings *" hint="Default for every match. You can change it for a single match when scheduling.">
                    <div className="flex flex-wrap items-center gap-3">
                      <input id="oversPerInnings" type="number" inputMode="numeric" min={1} max={100} step={1} className={inputCls + ' w-24 shrink-0 text-center [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none'} value={f.oversPerInnings} onChange={(e) => { setErr(''); set('oversPerInnings', e.target.value); }} />
                      <div className="flex gap-1.5">{[5, 6, 8, 10, 20, 50].map((n) => <button type="button" key={n} onClick={() => { setErr(''); set('oversPerInnings', String(n)); }} className={`rounded-full border px-3 py-1.5 text-xs ${Number(f.oversPerInnings) === n ? 'border-emerald-500 bg-emerald-950 text-emerald-300' : 'border-slate-700 hover:bg-slate-800'}`}>{n}</button>)}</div>
                    </div>
                  </Field>
                </div>
              )}
              {f.format === 'the_hundred' && <p className="mt-3 text-xs text-slate-400">The Hundred is fixed at 100 balls per innings.</p>}
              {f.format === 'test' && <p className="mt-3 text-xs text-slate-400">Test matches aren’t limited by overs.</p>}
              {['pair_cricket', 'test', 'box_cricket'].includes(f.format) && <p className="mt-2 text-xs text-amber-300">Heads up: this format is recorded, but matches are scored with standard limited-overs rules (no pairs or multi-innings logic yet).</p>}
            </div>
          </>}
          {step === 3 && <>
            <div><p className="mb-1.5 text-sm font-medium">Visibility</p><Pills options={['public', 'private']} value={f.visibility} onChange={(v) => set('visibility', v)} />
              <p className="mt-1 text-xs text-slate-500">{f.visibility === 'public' ? 'Listed on the home page for everyone.' : 'Hidden from listings. Only you can open it.'}</p></div>
            <label className="flex items-start gap-3 rounded-xl border border-slate-700 p-3">
              <input type="checkbox" className="mt-1 h-5 w-5 accent-emerald-500" checked={f.freeHitOnNoBall} onChange={(e) => set('freeHitOnNoBall', e.target.checked)} />
              <span><span className="block font-semibold">Free hit after a no-ball</span><span className="text-xs text-slate-400">The next legal ball can only be a run-out dismissal. Cannot be changed once a match starts.</span></span>
            </label>
            <label className="flex items-start gap-3 rounded-xl border border-slate-700 p-3">
              <input type="checkbox" className="mt-1 h-5 w-5 accent-emerald-500" checked={f.auctionEnabled} onChange={(e) => set('auctionEnabled', e.target.checked)} />
              <span><span className="block font-semibold">Enable player auction</span><span className="text-xs text-slate-400">Captains bid for players live. You can also skip this and create teams directly.</span></span>
            </label>
            {f.auctionEnabled && (
              <Field id="captainCount" text="How many captains will take part? *" hint="One captain per team. The auction can be scheduled or started once all of them have joined.">
                <div className="flex flex-wrap items-center gap-3">
                  <input id="captainCount" type="number" inputMode="numeric" min={2} max={32} step={1} className={inputCls + ' w-24 shrink-0 text-center [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none'} value={f.captainCount} onChange={(e) => { setErr(''); set('captainCount', e.target.value); }} />
                  <div className="flex gap-1.5">{[2, 4, 6, 8, 10].map((n) => <button type="button" key={n} onClick={() => { setErr(''); set('captainCount', String(n)); }} className={`rounded-full border px-3 py-1.5 text-xs ${Number(f.captainCount) === n ? 'border-emerald-500 bg-emerald-950 text-emerald-300' : 'border-slate-700 hover:bg-slate-800'}`}>{n}</button>)}</div>
                </div>
              </Field>
            )}
            <div className="rounded-xl bg-slate-950 p-3 text-sm text-slate-300"><p className="font-semibold">{f.name || 'Untitled'}</p><p className="text-slate-400">{f.ground}, {f.city} · {label(f.category)} · {label(f.format)}{usesOvers ? ` · ${f.oversPerInnings} overs` : ''}</p></div>
          </>}
          {err && <p role="alert" className="text-sm text-red-400">{err}</p>}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
            <button type="button" className={ghostBtn} disabled={step === 0} onClick={() => { setErr(''); setStep(step - 1); }}>Back</button>
            <div className="flex gap-2">
              <button type="button" className={ghostBtn} disabled={busy} onClick={() => submit('draft')}>Save draft</button>
              {step < STEPS.length - 1 ? <button key="next" type="button" className={primaryBtn} onClick={next}>Next</button> : <button key="submit" type="submit" className={primaryBtn} disabled={busy}>{busy ? 'Creating…' : 'Create & publish'}</button>}
            </div>
          </div>
        </form>
      </Card>
    </div>
  );
}
