import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../api';
import { Card, primaryBtn } from '../components/ui';

export function Join() {
  const { token } = useParams();
  const [state, setState] = useState<{ ok: boolean; msg: string; tid?: string } | null>(null);
  const sent = useRef(false); // an invite is single-use: React StrictMode must not accept it twice
  useEffect(() => {
    if (sent.current) return;
    sent.current = true;
    api('/invitations/accept', { body: { token } })
      .then((r) => setState({ ok: true, msg: `You joined as ${r.data.role}.`, tid: r.data.tournamentId }))
      .catch((e) => setState({ ok: false, msg: e.message }));
  }, [token]);
  return (
    <Card className="mx-auto max-w-md p-6 text-center">
      {!state ? <p>Checking invitation…</p> : <>
        <p role="status" className={state.ok ? 'text-emerald-300' : 'text-red-300'}>{state.msg}</p>
        {state.tid && <Link to={`/tournaments/${state.tid}`} className={primaryBtn + ' mt-4'}>Open tournament</Link>}
      </>}
    </Card>
  );
}
