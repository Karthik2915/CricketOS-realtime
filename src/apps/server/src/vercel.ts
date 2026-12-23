/**
 * Vercel entry point. The same Express app that runs in Docker is exported as a serverless handler:
 *  - the MongoDB connection is opened once per warm instance and reused;
 *  - there is no long-lived process, so Socket.IO is not started (the web app polls instead) and the auction start-time
 *    scheduler runs opportunistically on incoming requests;
 *  - configuration errors are answered with a readable JSON message instead of an opaque 500.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { IncomingMessage, ServerResponse } from 'node:http';

type Handler = (req: IncomingMessage, res: ServerResponse) => void;
interface Ready { app: Handler; tick: () => Promise<void> }

const g = globalThis as unknown as { __cricketos?: Promise<Ready> };

async function init(): Promise<Ready> {
  const [{ config }, { default: mongoose }, { createApp }, { runDueAuctions }, { logger }] = await Promise.all([
    import('./config.js'), import('mongoose'), import('./app.js'), import('./auctionLifecycle.js'), import('./logger.js'),
  ]);
  mongoose.set('strictQuery', true);
  mongoose.set('bufferCommands', true);
  await mongoose.connect(config.MONGO_URI, { serverSelectionTimeoutMS: 8_000, maxPoolSize: 5, maxIdleTimeMS: 60_000 });
  let last = 0;
  const tick = async () => {
    if (Date.now() - last < 5_000) return;
    last = Date.now();
    try { await runDueAuctions(); } catch (e) { logger.warn({ err: e }, 'auction tick failed'); }
  };
  return { app: createApp() as unknown as Handler, tick };
}

function sendJson(res: ServerResponse, status: number, body: unknown) {
  res.statusCode = status;
  res.setHeader('content-type', 'application/json');
  res.end(JSON.stringify(body));
}

function friendly(e: unknown): string {
  const issues = (e as any)?.issues as { path: (string | number)[]; message: string }[] | undefined;
  if (issues?.length) return `Missing or invalid environment variables: ${issues.map((i) => i.path.join('.')).join(', ')}. Set them in Vercel > Project > Settings > Environment Variables, then redeploy.`;
  const msg = (e as Error)?.message ?? String(e);
  if (/ECONNREFUSED|ENOTFOUND|ETIMEDOUT|ServerSelection|querySrv|bad auth|Authentication failed/i.test(msg)) {
    return `Cannot reach MongoDB (${msg.split('\n')[0]}). Check MONGO_URI and that the database allows connections from Vercel (Atlas: Network Access > 0.0.0.0/0).`;
  }
  return msg;
}

const here = path.dirname(fileURLToPath(import.meta.url));

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  try {
    g.__cricketos ??= init();
    const ready = await g.__cricketos;
    await ready.tick();
    ready.app(req, res);
  } catch (e) {
    g.__cricketos = undefined; // retry from scratch on the next request
    const message = friendly(e);
    console.error('[cricketos] startup failed:', message);
    const url = req.url ?? '/';
    if (!url.startsWith('/api') && !url.startsWith('/health') && !url.startsWith('/ready')) {
      // A page request (match link): still serve the plain app shell, the page will show its own error.
      try {
        const html = fs.readFileSync(path.resolve(here, '../../web/dist/index.html'), 'utf8');
        res.statusCode = 200; res.setHeader('content-type', 'text/html; charset=utf-8'); res.end(html); return;
      } catch { /* fall through */ }
    }
    sendJson(res, 503, { error: { code: 'SERVER_NOT_READY', message } });
  }
}
