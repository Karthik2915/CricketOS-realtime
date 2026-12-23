import { ReactNode, useEffect } from 'react';

export const Card = ({ children, className = '' }: { children: ReactNode; className?: string }) => (
  <div className={`rounded-2xl border border-slate-800 bg-slate-900/70 ${className}`}>{children}</div>
);
export const Chip = ({ children, tone = 'slate' }: { children: ReactNode; tone?: 'slate' | 'emerald' | 'amber' | 'sky' }) => {
  const t = { slate: 'bg-slate-800 text-slate-300', emerald: 'bg-emerald-950 text-emerald-300', amber: 'bg-amber-950 text-amber-300', sky: 'bg-sky-950 text-sky-300' }[tone];
  return <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-medium ${t}`}>{children}</span>;
};
export const Skeleton = ({ className = '' }: { className?: string }) => <div className={`animate-pulse rounded-2xl bg-slate-900 ${className}`} />;
export const Empty = ({ title, hint, action }: { title: string; hint?: string; action?: ReactNode }) => (
  <Card className="p-8 text-center"><p className="font-semibold">{title}</p>{hint && <p className="mt-1 text-sm text-slate-400">{hint}</p>}{action && <div className="mt-4">{action}</div>}</Card>
);
export const ErrorBox = ({ message, retry }: { message: string; retry?: () => void }) => (
  <Card className="border-red-900 p-4 text-sm" ><span role="alert" className="text-red-300">Couldn’t load: {message}</span>{retry && <button onClick={retry} className="ml-3 underline">Retry</button>}</Card>
);
export const PageTitle = ({ title, sub }: { title: string; sub?: string }) => (
  <header className="mb-5"><h1 className="text-2xl font-bold tracking-tight">{title}</h1>{sub && <p className="mt-1 text-sm text-slate-400">{sub}</p>}</header>
);
export const primaryBtn = 'inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-3 font-semibold text-white transition hover:bg-emerald-500 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400 disabled:opacity-50';
export const ghostBtn = 'inline-flex items-center justify-center gap-2 rounded-xl border border-slate-700 px-4 py-3 font-semibold transition hover:bg-slate-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-400';
export const inputCls = 'w-full rounded-xl border border-slate-700 bg-slate-950 p-3 text-base placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none';

export function Modal({ title, onClose, children, wide = false }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = prev; };
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 sm:items-center sm:p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label={title} className={`max-h-[92vh] w-full overflow-y-auto rounded-t-3xl border border-slate-700 bg-slate-900 p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-2xl sm:rounded-3xl ${wide ? 'sm:max-w-2xl' : 'sm:max-w-md'}`}>
        <div className="mb-4 flex items-center justify-between gap-3"><h2 className="text-lg font-bold">{title}</h2><button onClick={onClose} aria-label="Close" className="rounded-lg px-2 py-1 text-slate-400 hover:bg-slate-800">✕</button></div>
        {children}
      </div>
    </div>
  );
}

export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: { v: T; t: string; badge?: ReactNode }[]; value: T; onChange: (v: T) => void }) {
  return (
    <div role="tablist" className="-mx-4 mb-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-0">
      {tabs.map((x) => (
        <button key={x.v} role="tab" aria-selected={value === x.v} onClick={() => onChange(x.v)}
          className={`flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-4 py-2 text-sm transition ${value === x.v ? 'border-emerald-500 bg-emerald-950 text-emerald-300' : 'border-slate-700 text-slate-300 hover:bg-slate-800'}`}>{x.t}{x.badge}</button>
      ))}
    </div>
  );
}

export const Stat = ({ k, v, sub }: { k: string; v: ReactNode; sub?: string }) => (
  <div className="rounded-xl bg-slate-950 p-3"><p className="text-xs text-slate-400">{k}</p><p className="mt-0.5 text-2xl font-bold tabular-nums">{v ?? '–'}</p>{sub && <p className="text-[11px] text-slate-500">{sub}</p>}</div>
);

export const LiveDot = () => <span className="relative inline-flex h-2 w-2"><span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-red-500 opacity-60" /><span className="relative inline-flex h-2 w-2 rounded-full bg-red-500" /></span>;

/** Compact table used by scorecards and auction tables. Scrolls sideways on phones. */
export const Table = ({ children, className = '' }: { children: ReactNode; className?: string }) => (
  <div className={`overflow-x-auto ${className}`}><table className="w-full min-w-[420px] text-sm">{children}</table></div>
);
export const th = 'px-2 py-2 text-right text-xs font-medium uppercase tracking-wide text-slate-400 first:pl-4 first:text-left last:pr-4';
export const td = 'px-2 py-2 text-right tabular-nums first:pl-4 first:text-left last:pr-4';
