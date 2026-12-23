import React, { lazy, Suspense } from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter, Navigate, Route, Routes, useParams } from 'react-router-dom';
import './index.css';
import { bootstrapSession } from './api';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Layout } from './components/Layout';
import { RequireAuth } from './components/RequireAuth';
import { Skeleton } from './components/ui';
import { Home } from './pages/Home';
import { Login } from './pages/Login';
import { NotFound } from './pages/NotFound';

// Everything except the home page and login is split into its own chunk.
const AuctionRoom = lazy(() => import('./pages/AuctionRoom').then((m) => ({ default: m.AuctionRoom })));
const CreateTournament = lazy(() => import('./pages/CreateTournament').then((m) => ({ default: m.CreateTournament })));
const Join = lazy(() => import('./pages/Join').then((m) => ({ default: m.Join })));
const Leaderboard = lazy(() => import('./pages/Leaderboard').then((m) => ({ default: m.Leaderboard })));
const MatchPage = lazy(() => import('./pages/Match').then((m) => ({ default: m.MatchPage })));
const MyTournaments = lazy(() => import('./pages/MyTournaments').then((m) => ({ default: m.MyTournaments })));
const MatchOverlay = lazy(() => import('./pages/Overlay').then((m) => ({ default: m.MatchOverlay })));
const AuctionOverlay = lazy(() => import('./pages/Overlay').then((m) => ({ default: m.AuctionOverlay })));
const PlayerCareer = lazy(() => import('./pages/PlayerCareer').then((m) => ({ default: m.PlayerCareer })));
const Performance = lazy(() => import('./pages/Performance').then((m) => ({ default: m.Performance })));
const Scorer = lazy(() => import('./pages/Scorer').then((m) => ({ default: m.Scorer })));
const ForgotPassword = lazy(() => import('./pages/ResetPassword').then((m) => ({ default: m.ForgotPassword })));
const ResetPassword = lazy(() => import('./pages/ResetPassword').then((m) => ({ default: m.ResetPassword })));
const TournamentDetail = lazy(() => import('./pages/TournamentDetail').then((m) => ({ default: m.TournamentDetail })));

const LegacyLive = () => <Navigate to={`/matches/${useParams().matchId}`} replace />;
const LegacyScore = () => <Navigate to={`/score/${useParams().matchId}`} replace />;

void bootstrapSession();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ErrorBoundary>
      <BrowserRouter>
        <Suspense fallback={<div className="mx-auto max-w-3xl p-6"><Skeleton className="h-48" /></div>}>
          <Routes>
            <Route element={<Layout />}>
              <Route path="/" element={<Home />} />
              <Route path="/leaderboard" element={<Leaderboard />} />
              <Route path="/tournaments/:id" element={<TournamentDetail />} />
              <Route path="/matches/:id" element={<MatchPage />} />
              <Route path="/live/:matchId" element={<LegacyLive />} />
              <Route path="/players/:id" element={<PlayerCareer />} />
              <Route element={<RequireAuth />}>
                <Route path="/tournaments/new" element={<CreateTournament />} />
                <Route path="/my-tournaments" element={<MyTournaments />} />
                <Route path="/performance" element={<Performance />} />
                <Route path="/join/:token" element={<Join />} />
                <Route path="/auctions/:id" element={<AuctionRoom />} />
              </Route>
              <Route path="*" element={<NotFound />} />
            </Route>
            <Route path="/login" element={<Login />} />
            <Route path="/forgot-password" element={<ForgotPassword />} />
            <Route path="/reset-password" element={<ResetPassword />} />
            {/* Stream overlays: no app chrome, transparent background, no sign-in. */}
            <Route path="/overlay/auction/:auctionId" element={<AuctionOverlay />} />
            <Route path="/overlay/:matchId" element={<MatchOverlay />} />
            <Route element={<RequireAuth />}>
              <Route path="/score/:matchId" element={<Scorer />} />
              <Route path="/score/:matchId/:inningsNo" element={<LegacyScore />} />
            </Route>
          </Routes>
        </Suspense>
      </BrowserRouter>
    </ErrorBoundary>
  </React.StrictMode>,
);

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => { navigator.serviceWorker.register('/sw.js').catch(() => { /* private mode etc.: app works without it */ }); });
}
