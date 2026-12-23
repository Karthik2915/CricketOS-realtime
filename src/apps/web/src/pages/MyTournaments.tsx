import { Link } from 'react-router-dom';
import { Card, Chip, Empty, ErrorBox, PageTitle, Skeleton, primaryBtn } from '../components/ui';
import { fmtDate, label, useFetch } from '../hooks';

export function MyTournaments() {
  const { data, loading, error, reload } = useFetch<any[]>('/me/tournaments');
  return (
    <div>
      <PageTitle title="My Tournaments" sub="Tournaments you organize." />
      {loading ? <Skeleton className="h-28" /> : error ? <ErrorBox message={error} retry={reload} /> : !data?.length
        ? <Empty title="You haven’t created a tournament yet" action={<Link to="/tournaments/new" className={primaryBtn}>Add a Tournament</Link>} />
        : <div className="grid gap-3 sm:grid-cols-2">{data.map((t) => (
          <Link key={t._id} to={`/tournaments/${t._id}`}><Card className="p-4 transition hover:border-emerald-700">
            <div className="mb-2 flex gap-1.5"><Chip tone={t.status === 'draft' ? 'amber' : 'emerald'}>{t.status === 'active' ? 'Published' : label(t.status)}</Chip><Chip>{t.visibility}</Chip></div>
            <h3 className="font-semibold">{t.name}</h3><p className="text-sm text-slate-400">{t.ground}, {t.city} · {label(t.format)}</p><p className="mt-2 text-xs text-slate-500">{fmtDate(t.startDate)}</p>
          </Card></Link>))}</div>}
    </div>
  );
}
