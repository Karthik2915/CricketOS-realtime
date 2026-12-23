import { useState } from 'react';
import { CardSpec, renderCard } from '../shareCard';
import { ghostBtn } from './ui';

/**
 * Share a result. On phones this opens the system share sheet with the picture attached (so it goes straight into
 * WhatsApp); elsewhere it offers download, WhatsApp text and copy-link.
 */
export function ShareButton({ card, blob: makeBlob, text, filename, url, className = '' }: { card?: () => CardSpec; blob?: () => Promise<Blob>; text: string; filename: string; url?: string; className?: string }) {
  const render = () => (makeBlob ? makeBlob() : renderCard(card!()));
  const [open, setOpen] = useState(false);
  const [msg, setMsg] = useState('');
  const link = url ?? location.href;
  const body = `${text}\n${link}`;

  async function share() {
    setMsg('');
    try {
      const blob = await render();
      const file = new File([blob], filename, { type: 'image/png' });
      if (navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file], text: body }); return; }
      setOpen(true);
    } catch (e) {
      if ((e as Error).name === 'AbortError') return; // the person closed the share sheet
      setOpen(true);
    }
  }
  async function save() {
    try {
      const blob = await render();
      const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: filename });
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    } catch (e) { setMsg((e as Error).message); }
  }
  async function copy() {
    try { await navigator.clipboard.writeText(link); setMsg('Link copied'); } catch { setMsg('Copy the link from the address bar'); }
  }
  return (
    <div className={`relative inline-block ${className}`}>
      <button type="button" className={ghostBtn + ' !py-2 text-sm'} onClick={share} aria-haspopup="true" aria-expanded={open}>↗ Share</button>
      {open && (
        <div role="menu" className="absolute right-0 z-30 mt-2 w-56 space-y-1 rounded-2xl border border-slate-700 bg-slate-900 p-2 text-sm shadow-xl">
          <button role="menuitem" className="block w-full rounded-lg px-3 py-2 text-left hover:bg-slate-800" onClick={save}>Download picture</button>
          <a role="menuitem" className="block rounded-lg px-3 py-2 hover:bg-slate-800" target="_blank" rel="noopener noreferrer" href={`https://wa.me/?text=${encodeURIComponent(body)}`}>Send on WhatsApp</a>
          <button role="menuitem" className="block w-full rounded-lg px-3 py-2 text-left hover:bg-slate-800" onClick={copy}>Copy link</button>
          {msg && <p role="status" className="px-3 py-1 text-xs text-slate-400">{msg}</p>}
          <button className="block w-full rounded-lg px-3 py-1 text-left text-xs text-slate-500 hover:bg-slate-800" onClick={() => setOpen(false)}>Close</button>
        </div>
      )}
    </div>
  );
}
