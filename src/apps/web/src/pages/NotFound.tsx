import { Link } from 'react-router-dom';
import { Empty } from '../components/ui';
import { primaryBtn } from '../components/ui';
import { useTitle } from '../hooks';

export function NotFound() {
  useTitle('Not found');
  return <Empty title="We couldn’t find that page" hint="The link may be old, or the tournament may be private." action={<Link to="/" className={primaryBtn}>Back to home</Link>} />;
}
