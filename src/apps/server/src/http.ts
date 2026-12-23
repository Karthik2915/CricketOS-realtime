import crypto from 'node:crypto';
import { NextFunction, Request, Response } from 'express';
import { ScoringError } from '@cricketos/scoring-engine';
import mongoose from 'mongoose';
import { ZodError, ZodTypeAny, z } from 'zod';
import { logger } from './logger.js';

export class HttpError extends Error {
  constructor(public status: number, public code: string, message: string, public details?: unknown) {
    super(message);
  }
}

export function validate<T extends ZodTypeAny>(schema: T, data: unknown): z.infer<T> {
  const r = schema.safeParse(data);
  if (!r.success) throw new HttpError(400, 'VALIDATION', firstIssue(r.error), r.error.flatten());
  return r.data;
}

function firstIssue(e: ZodError): string {
  const i = e.issues[0];
  if (!i) return 'Invalid request';
  const where = i.path.length ? `${i.path.join('.')}: ` : '';
  return `${where}${i.message}`;
}

export const correlation = (req: Request, res: Response, next: NextFunction) => {
  const incoming = req.headers['x-request-id'];
  const id = typeof incoming === 'string' && /^[\w-]{8,64}$/.test(incoming) ? incoming : crypto.randomUUID();
  res.setHeader('x-request-id', id);
  (req as any).id = id;
  next();
};

/** Express 4 does not catch async errors; wrap every handler. */
export const wrap =
  (fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>) =>
  (req: Request, res: Response, next: NextFunction) =>
    fn(req, res, next).catch(next);

const OBJECT_ID = /^[a-f\d]{24}$/i;
export const isObjectId = (s: unknown): s is string => typeof s === 'string' && OBJECT_ID.test(s);

/** Router.param handler: a malformed id is simply "not found", never a 500 from a Mongoose CastError. */
export const objectIdParam = (_req: Request, _res: Response, next: NextFunction, value: string) =>
  isObjectId(value) ? next() : next(new HttpError(404, 'NOT_FOUND', 'Not found'));

export const toId = (v: unknown) => new mongoose.Types.ObjectId(String(v));

export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction) {
  const requestId = (req as any).id;
  const send = (status: number, code: string, message: string, details?: unknown) =>
    res.status(status).json({ error: { code, message, details, requestId } });
  if (err instanceof HttpError) return send(err.status, err.code, err.message, err.details);
  if (err instanceof ScoringError) return send(422, err.code, err.message);
  if (err instanceof ZodError) return send(400, 'VALIDATION', firstIssue(err), err.flatten());
  if ((err as any)?.type === 'entity.too.large') return send(413, 'TOO_LARGE', 'Request body is too large');
  if ((err as any)?.type === 'entity.parse.failed') return send(400, 'BAD_JSON', 'Request body is not valid JSON');
  if (err instanceof mongoose.Error.CastError) return send(404, 'NOT_FOUND', 'Not found');
  if ((err as any)?.code === 11000) return send(409, 'DUPLICATE', 'Resource already exists');
  logger.error({ err, requestId, path: req.path }, 'unhandled error');
  send(500, 'INTERNAL', 'Internal server error');
}
