import { useParams } from 'react-router-dom';
import { CareerStrip, SeasonLine } from '../components/HistoryParts';
import { Card, Empty, ErrorBox, PageTitle, Skeleton } from '../components/ui';
import { label, useFetch, useTitle } from '../hooks';

/** A player's record across every season on the platform. Public: only public tournaments are counted. */
export function PlayerCareer() {
  const { id } = useParams();
  const { data, loading, error, reload } = useFetch<any>(`/players/${id}/career`);
  useTitle(data?.player.fullName ?? 'Player');
  if (loading && !data) return <Skeleton className="h-60" />;
  if (error || !data) return <ErrorBox message={error || 'Not found'} retry={reload} />;
  return (
    <div className="space-y-5">
      <PageTitle title={data.player.fullName} sub={data.player.role ? label(data.player.role) : 'Career record'} />
      {!data.seasons.length ? <Empty title="No earlier seasons yet" hint="Season records appear here once a tournament this player was in is completed." /> : (
        <>
          <Card className="p-4"><CareerStrip career={data.career} /></Card>
          <div className="space-y-3">{data.seasons.map((h: any) => <Card key={h.tournamentId} className="p-4"><SeasonLine h={h} /></Card>)}</div>
        </>
      )}
    </div>
  );
}
