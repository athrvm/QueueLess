const { randomBytes } = require('node:crypto');
const jwt = require('jsonwebtoken');
const request = require('supertest');
const createApp = require('../src/app');

const origin = 'http://localhost:5173';
const secret = randomBytes(32);
const endpoint = '/api/v1/auth/logout';
const client = (mode = 'test') => request(createApp({
  NODE_ENV: mode, CLIENT_ORIGIN: origin, JWT_SECRET: secret.toString('hex'),
}));
const success = { success: true, message: 'Logout successful' };

test.each(['test', 'production'])('expires the host-only session cookie in %s', async mode => {
  const reply = await client(mode).post(endpoint).set('Origin', origin)
    .expect('Cache-Control', 'no-store').expect(200, success);
  expect(reply.headers['set-cookie']).toHaveLength(1);
  const [pair, ...flags] = reply.headers['set-cookie'][0].split('; ');
  expect(pair).toBe('queueless_session=');
  expect(flags).toEqual(expect.arrayContaining(['Path=/api/v1', 'HttpOnly', 'SameSite=Lax']));
  expect(flags.includes('Secure')).toBe(mode === 'production');
  expect(flags.some(value => /^(Domain|Max-Age)=/.test(value))).toBe(false);
  const expires = flags.find(value => value.startsWith('Expires='));
  expect(Date.parse(expires.slice(8))).toBeLessThan(Date.now());
});

test.each([
  ['missing', 'other=abc'],
  ['malformed', 'queueless_session=broken'],
  ['expired', 'queueless_session=' + jwt.sign({ sub: randomBytes(12).toString('hex') }, secret, { expiresIn: -1 })],
])('JSON clients can clear a %s session without authentication', async (_, cookie) => {
  await client().post(endpoint).set('Cookie', cookie).send({})
    .expect('Set-Cookie', /^queueless_session=;/).expect(200, success);
});

test.each(['null', 'https://untrusted.example', origin + '.invalid'])(
  'blocks an untrusted origin %s even for JSON', async value => {
    const reply = await client().post(endpoint).set('Origin', value).send({}).expect(403);
    expect(reply.headers['set-cookie']).toBeUndefined();
  });

test('rejects a form without an origin', async () => {
  const reply = await client().post(endpoint).type('form').send({ logout: 'yes' }).expect(403);
  expect(reply.headers['set-cookie']).toBeUndefined();
});

test('GET cannot log a user out', async () => {
  const reply = await client().get(endpoint).expect(404);
  expect(reply.headers['set-cookie']).toBeUndefined();
});
