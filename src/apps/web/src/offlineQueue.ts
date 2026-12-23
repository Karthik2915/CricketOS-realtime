// IndexedDB queue of unsynced scoring events. Events leave the queue only after the
// server confirms them (201, or 200 duplicate). Business errors move to 'rejected' for review.
const DB = 'cricketos', STORE = 'queue';
export interface Queued { id: string; matchId: string; inningsNo: number; body: any; status: 'pending' | 'rejected'; error?: string; at: number }

function open(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: 'id' });
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
const tx = async <T,>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> => {
  const db = await open();
  return new Promise((res, rej) => { const q = f(db.transaction(STORE, mode).objectStore(STORE)); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); });
};
export const enqueue = (q: Queued) => tx('readwrite', (s) => s.put(q));
export const remove = (id: string) => tx('readwrite', (s) => s.delete(id));
export const all = async () => ((await tx('readonly', (s) => s.getAll())) as Queued[]).sort((a, b) => a.at - b.at);
export const clearMatch = async (matchId: string) => { for (const q of await all()) if (q.matchId === matchId) await remove(q.id); };
