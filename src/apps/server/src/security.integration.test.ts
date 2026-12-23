// Needs a real MongoDB (TEST_MONGO_URI), like integration.test.ts.
import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

const sent: { to: string; text: string }[] = [];
vi.mock('./mailer.js', () => ({ sendMail: async (m: { to: string; text: string }) => { sent.push(m); return true; } }));

const URI = process.env.TEST_MONGO_URI;
const d = URI ? describe : describe.skip;
let app: import('express').Express;
const db = `cricketos_sec_${Date.now()}`;

beforeAll(async () => {
  if (!URI) return;
  await mongoose.connect(URI.replace(/\/?(\?.*)?$/, (_m, q) => `/${db}${q ?? ''}`));
  await Promise.all(Object.values(mongoose.models).map((m) => m.syncIndexes().catch(() => undefined)));
  app = (await import('./app.js')).createApp();
});
afterAll(async () => {
  if (!URI) return;
  await mongoose.connection.dropDatabase().catch(() => undefined);
  await mongoose.disconnect();
});

let n = 0;
async function user(name: string) {
  const email = `${name.toLowerCase().replace(/\W/g, '')}${++n}${Date.now()}@example.com`;
  const r = await request(app).post('/api/auth/register').send({ name, email, password: 'correct-horse-battery' });
  expect(r.status).toBe(201);
  return { token: r.body.data.access as string, email, cookie: (r.headers['set-cookie'] as unknown as string[]).map((c) => c.split(';')[0]).join('; ') };
}
const auth = (t: string) => ({ Authorization: `Bearer ${t}` });

d('password reset', () => {
  it('emails a single-use link, signs out other sessions, and does not reveal unknown addresses', async () => {
    const u = await user('Reset Person');
    sent.length = 0;
    await request(app).post('/api/auth/forgot-password').send({ email: 'ghost@example.com' }).expect(204);
    expect(sent).toHaveLength(0);
    await request(app).post('/api/auth/forgot-password').send({ email: u.email.toUpperCase() }).expect(204);
    expect(sent).toHaveLength(1);
    const token = /#token=([\w-]+)/.exec(sent[0].text)![1];

    await request(app).post('/api/auth/reset-password').send({ token: 'x'.repeat(43), password: 'a-brand-new-password' }).expect(400);
    await request(app).post('/api/auth/reset-password').send({ token, password: 'a-brand-new-password' }).expect(204);
    await request(app).post('/api/auth/reset-password').send({ token, password: 'another-new-password' }).expect(400); // single use

    await request(app).post('/api/auth/refresh').set('Cookie', u.cookie).expect(401); // old session is gone
    await request(app).post('/api/auth/login').send({ email: u.email, password: 'correct-horse-battery' }).expect(401);
    await request(app).post('/api/auth/login').send({ email: u.email, password: 'a-brand-new-password' }).expect(200);
  });

  it('rejects an expired token', async () => {
    const u = await user('Expired Person');
    sent.length = 0;
    await request(app).post('/api/auth/forgot-password').send({ email: u.email }).expect(204);
    const token = /#token=([\w-]+)/.exec(sent[0].text)![1];
    await mongoose.connection.collection('users').updateOne({ email: u.email }, { $set: { passwordResetExpires: new Date(Date.now() - 1000) } });
    await request(app).post('/api/auth/reset-password').send({ token, password: 'a-brand-new-password' }).expect(400);
  });
});

d('auction visibility', () => {
  it('keeps the auction of a private tournament away from strangers (REST) and lets the organizer in', async () => {
    const org = await user('Private Org');
    const stranger = await user('Stranger');
    const t = await request(app).post('/api/tournaments').set(auth(org.token)).send({
      name: 'Secret Cup', city: 'Pune', ground: 'Main', organizerName: 'Org', organizerContact: '9999999999', oversPerInnings: 2, status: 'active', visibility: 'private',
    });
    expect(t.status).toBe(201);
    const a = await request(app).post(`/api/tournaments/${t.body.data._id}/auctions`).set(auth(org.token)).send({ name: 'Secret auction' });
    expect(a.status).toBe(201);
    const id = a.body.data._id;
    await request(app).get(`/api/auctions/${id}`).set(auth(stranger.token)).expect(404);
    await request(app).get(`/api/auctions/${id}/scouting`).set(auth(stranger.token)).expect(404);
    await request(app).get(`/api/auctions/${id}`).set(auth(org.token)).expect(200);
    await request(app).get(`/api/auctions/${id}/scouting`).set(auth(org.token)).expect(200);
  });
});
