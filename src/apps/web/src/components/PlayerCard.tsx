import { ChangeEvent, useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { CardData, photoToDataUrl, playerCardBlob, renderPlayerCard } from '../playerCard';
import { Chip, ErrorBox, Modal, Skeleton, ghostBtn, primaryBtn } from './ui';
import { ShareButton } from './ShareButton';

/** Shows one player's collectible card (front and back) and, for the organizer, lets them set the player's photo. */
export function PlayerCardModal({ auctionId, playerId, isOrganizer, onClose, onChanged }: { auctionId: string; playerId: string; isOrganizer: boolean; onClose: () => void; onChanged?: () => void }) {
  const [d, setD] = useState<(CardData & { basePrice?: number }) | null>(null);
  const [err, setErr] = useState('');
  const [side, setSide] = useState<'front' | 'back'>('front');
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const file = useRef<HTMLInputElement>(null);

  async function load() {
    try { setD((await api(`/auctions/${auctionId}/cards/${playerId}`)).data); setErr(''); } catch (e) { setErr((e as Error).message); }
  }
  useEffect(() => { void load(); }, [auctionId, playerId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Redraw whenever the data or the side changes; free the previous picture.
  useEffect(() => {
    if (!d) return;
    let dead = false; let made = '';
    renderPlayerCard(d, side).then((c) => c.toBlob((b) => { if (b && !dead) { made = URL.createObjectURL(b); setUrl(made); } }, 'image/png')).catch((e) => setErr(e.message));
    return () => { dead = true; if (made) URL.revokeObjectURL(made); };
  }, [d, side]);

  async function pick(e: ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0]; e.target.value = '';
    if (!f) return;
    setBusy(true); setErr('');
    try {
      const data = await photoToDataUrl(f);
      await api(`/auctions/${auctionId}/players/${playerId}/photo`, { method: 'PUT', body: { data } });
      await load(); onChanged?.();
    } catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
  }
  async function removePhoto() {
    setBusy(true); setErr('');
    try { await api(`/auctions/${auctionId}/players/${playerId}/photo`, { method: 'DELETE' }); await load(); onChanged?.(); } catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
  }

  return (
    <Modal title={d?.name ? `${d.name} · player card` : 'Player card'} onClose={onClose}>
      {err && !d ? <ErrorBox message={err} retry={load} /> : !d ? <Skeleton className="h-96" /> : (
        <div className="space-y-3">
          <div className="flex items-center gap-2">
            <button className={`${side === 'front' ? primaryBtn : ghostBtn} !py-1.5 text-sm`} onClick={() => setSide('front')}>Front</button>
            <button className={`${side === 'back' ? primaryBtn : ghostBtn} !py-1.5 text-sm`} onClick={() => setSide('back')}>Back</button>
            {d.state === 'sold' && <Chip tone="emerald">Sold · {d.price}</Chip>}
            {d.state === 'unsold' && <Chip tone="amber">Unsold</Chip>}
            <ShareButton className="ml-auto" blob={() => playerCardBlob(d, 'pair')} text={`${d.name}${d.tournamentName ? ` · ${d.tournamentName}` : ''} auction card`} filename={`${d.name.replace(/\s+/g, '-').toLowerCase()}-card.png`} />
          </div>
          <div className="mx-auto max-w-[300px] overflow-hidden rounded-2xl bg-slate-950" style={{ aspectRatio: '660 / 900' }}>
            {url ? <img src={url} alt={`${d.name} card, ${side}`} className="h-full w-full" /> : <Skeleton className="h-full w-full" />}
          </div>
          {!d.career && <p className="text-center text-xs text-slate-400">New player: stats appear once they have a completed season on CricketOS.</p>}
          {isOrganizer && (
            <div className="flex flex-wrap items-center justify-center gap-2">
              <input ref={file} type="file" accept="image/*" className="hidden" onChange={pick} aria-label="Choose a photo" />
              <button className={ghostBtn + ' !py-2 text-sm'} disabled={busy} onClick={() => file.current?.click()}>{busy ? 'Saving…' : d.photo ? 'Change photo' : 'Add photo'}</button>
              {d.photo && <button className="text-xs text-slate-400 underline hover:text-red-300" disabled={busy} onClick={() => window.confirm('Remove this photo?') && removePhoto()}>Remove photo</button>}
            </div>
          )}
          {err && <p role="alert" className="text-center text-sm text-red-400">{err}</p>}
        </div>
      )}
    </Modal>
  );
}
