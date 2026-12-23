import { hash as argonHash, verify as argonVerify } from '@node-rs/argon2';
const argon2 = { hash: (p: string) => argonHash(p), verify: (h: string, p: string) => argonVerify(h, p).catch(() => false) };
import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { CookieOptions, NextFunction, Request, Response, Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { config, isProd, onVercel } from './config.js';
import { Match, Tournament, User } from './models.js';
import { HttpError, validate, wrap } from './http.js';
import { sendMail } from './mailer.js';

export interface AuthUser {
  id: string;
  platformRole: 'admin' | 'user';
}
declare module 'express-serve-static-core' {
  interface Request {
    user?: AuthUser;
  }
}

const sha = (s: string) => crypto.createHash('sha256').update(s).digest('hex');

const REFRESH_COOKIE = 'cos_rt';
const REFRESH_DAYS = 30;
const MAX_SESSIONS = 10; // refresh tokens kept per user (one per device / browser)
const GRACE_MS = 15_000; // a just-rotated refresh token still works this long, so two tabs can race safely

const cookieOpts = (): CookieOptions => ({
  httpOnly: true,
  secure: isProd,
  sameSite: 'strict',
  path: '/api/auth',
  maxAge: REFRESH_DAYS * 86_400_000,
});

function issueTokens(user: { id: string; platformRole: string }) {
  const access = jwt.sign({ sub: user.id, pr: user.platformRole }, config.JWT_ACCESS_SECRET, { expiresIn: '15m' });
  const refresh = jwt.sign({ sub: user.id, jti: crypto.randomUUID() }, config.JWT_REFRESH_SECRET, { expiresIn: `${REFRESH_DAYS}d` });
  return { access, refresh };
}

/** Decode the bearer token when present. Never throws. */
export function userFromRequest(req: Request): AuthUser | null {
  const h = req.headers.authorization;
  if (!h?.startsWith('Bearer ')) return null;
  try {
    const p = jwt.verify(h.slice(7), config.JWT_ACCESS_SECRET) as jwt.JwtPayload;
    return { id: String(p.sub), platformRole: p.pr === 'admin' ? 'admin' : 'user' };
  } catch {
    return null;
  }
}

export function userFromToken(token: unknown): AuthUser | null {
  if (typeof token !== 'string') return null;
  return userFromRequest({ headers: { authorization: `Bearer ${token}` } } as Request);
}

export function requireAuth(req: Request, _res: Response, next: NextFunction) {
  if (!req.headers.authorization?.startsWith('Bearer ')) return next(new HttpError(401, 'UNAUTHENTICATED', 'Login required'));
  const u = userFromRequest(req);
  if (!u) return next(new HttpError(401, 'UNAUTHENTICATED', 'Invalid or expired token'));
  req.user = u;
  next();
}

/** Attach req.user when a valid token is sent, but let anonymous visitors through. */
export function optionalAuth(req: Request, _res: Response, next: NextFunction) {
  const u = userFromRequest(req);
  if (u) req.user = u;
  next();
}

/** Resource-level authorization: caller must organize the tournament (or be admin). */
export async function assertOrganizer(user: AuthUser, tournamentId: string) {
  if (user.platformRole === 'admin') return;
  const t = await Tournament.findById(tournamentId).select('organizerUserId');
  if (!t) throw new HttpError(404, 'NOT_FOUND', 'Tournament not found');
  if (String(t.organizerUserId) !== user.id) throw new HttpError(403, 'FORBIDDEN', 'Organizer access required');
}

export async function isOrganizer(user: AuthUser | undefined | null, tournamentId: string): Promise<boolean> {
  if (!user) return false;
  if (user.platformRole === 'admin') return true;
  const t = await Tournament.findById(tournamentId).select('organizerUserId').lean();
  return !!t && String(t.organizerUserId) === user.id;
}

/** Can this user score the match? Assigned scorers, tournament scorers, the organizer or an admin. */
export async function canScoreMatch(user: AuthUser | undefined | null, match: any): Promise<boolean> {
  if (!user) return false;
  if (user.platformRole === 'admin') return true;
  if ((match.scorers ?? []).some((s: unknown) => String(s) === user.id)) return true;
  const t: any = await Tournament.findById(match.tournamentId).select('organizerUserId officials').lean();
  if (!t) return false;
  if (String(t.organizerUserId) === user.id) return true;
  return (t.officials ?? []).some((o: any) => o.role === 'scorer' && String(o.userId) === user.id);
}

/** Scorers assigned to this match, scorers of its tournament, or the tournament organizer / admin. */
export async function assertScorer(user: AuthUser, matchId: string): Promise<any> {
  const m: any = await Match.findById(matchId);
  if (!m) throw new HttpError(404, 'NOT_FOUND', 'Match not found');
  if (!(await canScoreMatch(user, m))) throw new HttpError(403, 'FORBIDDEN', 'You are not a scorer for this match');
  return m;
}

const password = z.string().min(10, 'Password must be at least 10 characters').max(128);
const credentials = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  email: z.string().trim().email().max(254),
  password,
});

export const authRouter = Router();
const limiter = rateLimit({ windowMs: 15 * 60_000, limit: 20, standardHeaders: true, legacyHeaders: false, skip: () => config.NODE_ENV === 'test' });
/** Per-account throttle on top of the per-IP one: slows a distributed guessing attack on one email address. */
const perAccount = (limit: number) => rateLimit({
  windowMs: 15 * 60_000, limit, standardHeaders: false, legacyHeaders: false, skip: () => config.NODE_ENV === 'test',
  keyGenerator: (req) => `acct:${String(req.body?.email ?? '').toLowerCase().slice(0, 254)}`,
  message: { error: { code: 'RATE_LIMITED', message: 'Too many attempts, try again later' } },
});
const loginPerAccount = perAccount(10);
const resetPerAccount = perAccount(5);

const RESET_MINUTES = 60;
export const newResetToken = () => crypto.randomBytes(32).toString('base64url');

const publicUser = (u: any) => ({ id: u.id, name: u.name, email: u.email, platformRole: u.platformRole, playerId: u.playerId ? String(u.playerId) : null });

/** Persist the new refresh token (bounded list) and send it as an httpOnly cookie. */
async function startSession(res: Response, req: Request, user: any, replacing?: string) {
  const tokens = issueTokens({ id: user.id, platformRole: user.platformRole });
  const doc: any = await User.findById(user._id).select('+refreshTokenHashes +refreshGrace');
  let hashes: string[] = doc.refreshTokenHashes.filter((h: string) => h !== replacing);
  hashes.push(sha(tokens.refresh));
  if (hashes.length > MAX_SESSIONS) hashes = hashes.slice(-MAX_SESSIONS);
  const now = Date.now();
  const grace = (doc.refreshGrace as { hash: string; until: Date }[]).filter((g) => +g.until > now);
  if (replacing) grace.push({ hash: replacing, until: new Date(now + GRACE_MS) });
  await User.updateOne({ _id: user._id }, { $set: { refreshTokenHashes: hashes, refreshGrace: grace } });
  res.cookie(REFRESH_COOKIE, tokens.refresh, cookieOpts());
  // API clients without cookies can ask for the refresh token in the body.
  return { access: tokens.access, ...(req.headers['x-token-transport'] === 'body' ? { refresh: tokens.refresh } : {}) };
}

authRouter.post('/register', limiter, wrap(async (req, res) => {
  const body = validate(credentials.required({ name: true }), req.body);
  const email = body.email.toLowerCase();
  if (await User.exists({ email })) throw new HttpError(409, 'EMAIL_TAKEN', 'Email already registered');
  const user = await User.create({ name: body.name, email, passwordHash: await argon2.hash(body.password) });
  res.status(201).json({ data: { user: publicUser(user), ...(await startSession(res, req, user)) } });
}));

// A fixed dummy hash keeps login time the same whether or not the email exists. Built on first use (no top-level await).
let dummyHash: Promise<string> | undefined;
const getDummyHash = () => (dummyHash ??= argon2.hash('not-a-real-password'));

authRouter.post('/login', limiter, loginPerAccount, wrap(async (req, res) => {
  const body = validate(credentials.pick({ email: true, password: true }), req.body);
  const user = await User.findOne({ email: body.email.toLowerCase() }).select('+passwordHash');
  const ok = await argon2.verify(user?.passwordHash ?? (await getDummyHash()), body.password);
  if (!user || !ok) throw new HttpError(401, 'BAD_CREDENTIALS', 'Invalid email or password');
  res.json({ data: { user: publicUser(user), ...(await startSession(res, req, user)) } });
}));

/** Refresh-token rotation: each refresh token is single-use. Reuse outside the grace window revokes all sessions. */
authRouter.post('/refresh', wrap(async (req, res) => {
  const refresh: unknown = req.cookies?.[REFRESH_COOKIE] ?? req.body?.refresh;
  if (typeof refresh !== 'string') throw new HttpError(401, 'UNAUTHENTICATED', 'No session');
  let sub: string;
  try {
    sub = String((jwt.verify(refresh, config.JWT_REFRESH_SECRET) as jwt.JwtPayload).sub);
  } catch {
    res.clearCookie(REFRESH_COOKIE, { path: '/api/auth' });
    throw new HttpError(401, 'UNAUTHENTICATED', 'Invalid refresh token');
  }
  const user: any = await User.findById(sub).select('+refreshTokenHashes +refreshGrace');
  if (!user) throw new HttpError(401, 'UNAUTHENTICATED', 'Invalid refresh token');
  const h = sha(refresh);
  const live = user.refreshTokenHashes.includes(h);
  const inGrace = (user.refreshGrace as { hash: string; until: Date }[]).some((g) => g.hash === h && +g.until > Date.now());
  if (!live && !inGrace) {
    await User.updateOne({ _id: user._id }, { $set: { refreshTokenHashes: [], refreshGrace: [] } }); // reuse detected
    res.clearCookie(REFRESH_COOKIE, { path: '/api/auth' });
    throw new HttpError(401, 'TOKEN_REUSE', 'Session revoked, please log in again');
  }
  res.json({ data: { user: publicUser(user), ...(await startSession(res, req, user, live ? h : undefined)) } });
}));

authRouter.post('/logout', wrap(async (req, res) => {
  const refresh: unknown = req.cookies?.[REFRESH_COOKIE] ?? req.body?.refresh;
  if (typeof refresh === 'string') {
    try {
      const sub = String((jwt.verify(refresh, config.JWT_REFRESH_SECRET) as jwt.JwtPayload).sub);
      await User.updateOne({ _id: sub }, { $pull: { refreshTokenHashes: sha(refresh) } });
    } catch { /* invalid or expired token: nothing to revoke */ }
  }
  res.clearCookie(REFRESH_COOKIE, { path: '/api/auth' });
  res.status(204).end();
}));

authRouter.get('/me', requireAuth, wrap(async (req, res) => {
  const user = await User.findById(req.user!.id);
  if (!user) throw new HttpError(401, 'UNAUTHENTICATED', 'Account no longer exists');
  res.json({ data: { user: publicUser(user) } });
}));

/**
 * Forgot password. Always answers 204 whether or not the address is registered, so it cannot be used to find out who
 * has an account. The link carries a random token; only its hash is stored.
 */
authRouter.post('/forgot-password', limiter, resetPerAccount, wrap(async (req, res) => {
  const body = validate(z.object({ email: z.string().trim().email().max(254) }), req.body);
  const user = await User.findOne({ email: body.email.toLowerCase() });
  if (user) {
    const token = newResetToken();
    await User.updateOne({ _id: user._id }, { $set: { passwordResetHash: sha(token), passwordResetExpires: new Date(Date.now() + RESET_MINUTES * 60_000) } });
    const link = `${config.APP_URL}/reset-password#token=${token}`;
    // Serverless functions are frozen once the response is sent, so on Vercel the mail must finish first.
    const mail = sendMail({
      to: user.email,
      subject: 'Reset your CricketOS password',
      text: `Hi ${user.name},\n\nUse this link to choose a new password (valid for ${RESET_MINUTES} minutes):\n${link}\n\nIf you did not ask for this, you can ignore this email: your password has not changed.`,
    });
    if (onVercel) await mail;
  }
  res.status(204).end();
}));

authRouter.post('/reset-password', limiter, wrap(async (req, res) => {
  const body = validate(z.object({ token: z.string().min(20).max(200), password }), req.body);
  const user: any = await User.findOne({ passwordResetHash: sha(body.token), passwordResetExpires: { $gt: new Date() } }).select('+passwordResetHash');
  if (!user) throw new HttpError(400, 'BAD_RESET_TOKEN', 'This reset link is invalid or has expired');
  // Single use: the conditional update also makes two racing requests with one token safe. Every session is signed out.
  const used = await User.updateOne(
    { _id: user._id, passwordResetHash: sha(body.token) },
    { $set: { passwordHash: await argon2.hash(body.password), refreshTokenHashes: [], refreshGrace: [] }, $unset: { passwordResetHash: 1, passwordResetExpires: 1 } },
  );
  if (!used.modifiedCount) throw new HttpError(400, 'BAD_RESET_TOKEN', 'This reset link is invalid or has expired');
  res.clearCookie(REFRESH_COOKIE, { path: '/api/auth' });
  res.status(204).end();
}));

authRouter.post('/change-password', requireAuth, limiter, wrap(async (req, res) => {
  const body = validate(z.object({ currentPassword: z.string().max(128), newPassword: password }), req.body);
  const user = await User.findById(req.user!.id).select('+passwordHash');
  if (!user || !(await argon2.verify(user.passwordHash, body.currentPassword))) throw new HttpError(401, 'BAD_CREDENTIALS', 'Current password is incorrect');
  // Changing the password signs out every other device.
  await User.updateOne({ _id: user._id }, { $set: { passwordHash: await argon2.hash(body.newPassword), refreshTokenHashes: [], refreshGrace: [] }, $unset: { passwordResetHash: 1, passwordResetExpires: 1 } });
  res.json({ data: { user: publicUser(user), ...(await startSession(res, req, user)) } });
}));

export { sha };
