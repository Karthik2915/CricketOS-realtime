import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth, useAuthReady } from '../api';
import { Skeleton } from './ui';

export function RequireAuth() {
  const loc = useLocation();
  const auth = useAuth();
  const ready = useAuthReady();
  if (!auth && !ready) {
    return <div className="mx-auto max-w-3xl p-6"><Skeleton className="h-48" /></div>;
  }
  return auth ? <Outlet /> : <Navigate to="/login" replace state={{ from: loc.pathname }} />;
}
