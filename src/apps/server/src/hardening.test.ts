import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { parseOrigins } from './config.js';

describe('parseOrigins', () => {
  it('trims whitespace and trailing slashes and drops empties', () => {
    expect(parseOrigins(' https://a.com/ , https://b.com,, ')).toEqual(['https://a.com', 'https://b.com']);
  });
});

describe('password reset (no database needed)', () => {
  it('generates long, unique, URL-safe tokens', async () => {
    const { newResetToken } = await import('./auth.js');
    const a = newResetToken();
    expect(a).toMatch(/^[\w-]{43}$/);
    expect(newResetToken()).not.toBe(a);
  });

  it('rejects malformed requests before touching the database', async () => {
    const { createApp } = await import('./app.js');
    const app = createApp();
    expect((await request(app).post('/api/auth/forgot-password').send({ email: 'nope' })).status).toBe(400);
    expect((await request(app).post('/api/auth/reset-password').send({ token: 'short', password: 'long-enough-password' })).status).toBe(400);
    expect((await request(app).post('/api/auth/reset-password').send({ token: 'x'.repeat(43), password: 'short' })).status).toBe(400);
  });

  it('answers unknown endpoints with a JSON 404 and sets security headers', async () => {
    const { createApp } = await import('./app.js');
    const r = await request(createApp()).get('/api/does-not-exist');
    expect(r.status).toBe(404);
    expect(r.body.error.code).toBe('NOT_FOUND');
    expect(r.headers['x-content-type-options']).toBe('nosniff');
    expect(r.headers['x-powered-by']).toBeUndefined();
  });
});
