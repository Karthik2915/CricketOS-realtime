import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import compression from 'compression';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import mongoose from 'mongoose';
import { pinoHttp } from 'pino-http';
import rateLimit from 'express-rate-limit';
import { config } from './config.js';
import { authRouter } from './auth.js';
import { auctions } from './auctions.js';
import { correlation, errorHandler, HttpError } from './http.js';
import { home } from './home.js';
import { logger } from './logger.js';
import { matches } from './matches.js';
import { api } from './routes.js';
import { seasons } from './seasons.js';
import { injectMeta, ogFor } from './share.js';

const here = path.dirname(fileURLToPath(import.meta.url));

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  if (config.TRUST_PROXY) app.set('trust proxy', config.TRUST_PROXY);
  app.use(correlation);
  app.use(pinoHttp({
    logger: logger as any, genReqId: (req) => (req as any).id,
    autoLogging: { ignore: (req) => req.url === '/health' || req.url === '/ready' },
    customLogLevel: (_req: any, res: any, err: any) => (err || res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info'),
  }));
  app.use(helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
        fontSrc: ["'self'", 'https://fonts.gstatic.com'],
        imgSrc: ["'self'", 'data:', 'blob:'],
        connectSrc: ["'self'", 'ws:', 'wss:'],
        workerSrc: ["'self'"],
        manifestSrc: ["'self'"],
        objectSrc: ["'none'"],
        frameAncestors: ["'none'"],
        upgradeInsecureRequests: config.NODE_ENV === 'production' ? [] : null,
      },
    },
  }));
  app.use(compression());
  app.use(cors({ origin: config.CLIENT_ORIGINS, credentials: true }));
  app.use(express.json({ limit: '200kb' }));
  app.use(cookieParser());

  // Liveness never touches the database; readiness does, so an orchestrator stops routing to an instance that lost it.
  app.get('/health', (_req, res) => res.json({ ok: true }));
  app.get('/ready', async (_req, res) => {
    try {
      await mongoose.connection.db!.admin().ping();
      res.json({ ok: true });
    } catch {
      res.status(503).json({ ok: false });
    }
  });

  // The auction version check runs every second per viewer, often many viewers behind one venue IP: give it its own allowance.
  const isVersionCheck = (path: string) => /^\/auctions\/[a-f\d]{24}\/version$/i.test(path);
  const limit = (max: number, skip: (path: string) => boolean) => rateLimit({ windowMs: 60_000, limit: max, standardHeaders: true, legacyHeaders: false, skip: (req) => config.NODE_ENV === 'test' || skip(req.path) });
  app.use('/api', limit(600, isVersionCheck), limit(3000, (p) => !isVersionCheck(p)));
  // API answers are live data: never let a browser or CDN reuse one (individual routes may override).
  app.use('/api', (_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
  app.use('/api/auth', authRouter);
  app.use('/api', home); // registered first: /home/*, /me/*, /leaderboard
  app.use('/api', api);
  app.use('/api', matches);
  app.use('/api', auctions);
  app.use('/api', seasons);
  app.use('/api', (_req, _res, next) => next(new HttpError(404, 'NOT_FOUND', 'No such endpoint')));

  // Serve the built web app (single deployable). Hashed assets cache forever; index.html and the service worker never do.
  const dist = path.resolve(config.WEB_DIST ?? path.join(here, '../../web/dist'));
  if (fs.existsSync(path.join(dist, 'index.html'))) {
    app.use(express.static(dist, {
      index: false,
      setHeaders: (res, file) => {
        if (/[\\/]assets[\\/]/.test(file)) res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        else if (/sw\.js$|index\.html$|manifest/.test(file)) res.setHeader('Cache-Control', 'no-cache');
        else res.setHeader('Cache-Control', 'public, max-age=3600');
      },
    }));
    const indexHtml = fs.readFileSync(path.join(dist, 'index.html'), 'utf8');
    app.get('*', async (req, res, next) => {
      if (req.path.startsWith('/api/') || req.path.startsWith('/socket.io/')) return next();
      res.setHeader('Cache-Control', 'no-cache');
      // Match and tournament links get their own title/description so WhatsApp previews show the score.
      try {
        const meta = await ogFor(req.path);
        if (meta) {
          const origin = `${req.protocol}://${req.get('host')}`;
          return void res.type('html').send(injectMeta(indexHtml, meta, origin + req.path, `${origin}/icon-512.png`));
        }
      } catch { /* a failed lookup must never break the page: fall through to the plain shell */ }
      res.type('html').send(indexHtml);
    });
  }
  app.use(errorHandler);
  return app;
}
