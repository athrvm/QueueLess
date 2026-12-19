const request = require('supertest');
const jwt = require('jsonwebtoken');
const { randomBytes, randomUUID } = require('node:crypto');
const createApp = require('../src/app');
const { connectDB, disconnectDB } = require('../src/config/db');
const User = require('../src/models/User');

const secret = randomBytes(32);
const origin = 'http://localhost:5173';
const endpoint = '/api/v1/auth/login';
const credentials = { email: 'login@example.org', password: ' Test passphrase ' };
const client = (mode = 'test') => request(createApp({
  NODE_ENV: mode, CLIENT_ORIGIN: origin, JWT_SECRET: secret.toString('hex'),
}));

test.each([
  {}, { email: 'bad' }, { email: { $ne: null } }, { password: '' },
  { password: 'é'.repeat(37) }, { password: 42 }, { role: 'admin' },
].map(changes => Object.keys(changes).length ? { ...credentials, ...changes } : {}))(
  'rejects invalid login body %#', async body => {
    const response = await client().post(endpoint).send(body).expect(400);
    expect(response.headers['set-cookie']).toBeUndefined();
    expect(response.text).not.toContain(credentials.password);
  });

test.each(['https://untrusted.example', 'null'])('blocks origin %s', async value => {
  const response = await client().post(endpoint).set('Origin', value).send(credentials).expect(403);
  expect(response.headers['set-cookie']).toBeUndefined();
});

test('rejects browser form submissions without an origin', async () => {
  await client().post(endpoint).type('form').send(credentials).expect(415);
});

test('login has a separate failure budget from registration', async () => {
  const app = client();
  for (let i = 0; i < 10; i++) await app.post(endpoint).send({}).expect(400);
  await app.post(endpoint).send(credentials).expect(429).expect('Retry-After', /\d+/);
  await app.post('/api/v1/auth/register').send({}).expect(400);
});

function checkCookie(response, secure) {
  const cookies = response.headers['set-cookie'];
  expect(cookies).toHaveLength(1);
  const [pair, ...flags] = cookies[0].split('; ');
  expect(flags).toEqual(expect.arrayContaining(['HttpOnly', 'SameSite=Lax', 'Path=/api/v1', 'Max-Age=3600']));
  expect(flags.includes('Secure')).toBe(secure);
  expect(flags.some(flag => flag.startsWith('Domain='))).toBe(false);
  const [name, token] = pair.split('=');
  expect(name).toBe('queueless_session');
  expect(response.text).not.toContain(token);
  expect(response.headers['cache-control']).toBe('no-store');
  const claims = jwt.verify(token, secret, { algorithms: ['HS256'] });
  expect(claims).toEqual({ sub: response.body.data.user.id, iat: expect.any(Number), exp: claims.iat + 3600 });
  expect(() => jwt.verify(token, secret, { clockTimestamp: claims.exp })).toThrow(jwt.TokenExpiredError);
}

describe.runIf(process.env.TEST_MONGO_PORT)('customer login', () => {
  const dbName = 'queueless_login_' + randomUUID().replaceAll('-', '');
  beforeAll(async () => {
    const port = Number(process.env.TEST_MONGO_PORT);
    await connectDB(`mongodb://127.0.0.1:${port}/${dbName}`);
    await client().post('/api/v1/auth/register').send({ ...credentials, name: 'Sam' }).expect(201);
  }, 15000);
  afterAll(async () => {
    try {
      if (User.db.name === dbName) await User.db.dropDatabase();
    } finally {
      await disconnectDB();
    }
  });

  test('normalises email, preserves password spaces and issues a valid cookie', async () => {
    const response = await client().post(endpoint).set('Origin', origin)
      .send({ ...credentials, email: ' LOGIN@EXAMPLE.ORG ' }).expect(200);
    const user = await User.findOne({ email: credentials.email });
    expect(response.body).toEqual({
      success: true, message: 'Login successful',
      data: { user: { id: user.id, email: credentials.email, name: 'Sam', role: 'customer', organisation: null } },
    });
    checkCookie(response, false);
  });

  test('unknown, incorrect and inactive credentials return the same failure', async () => {
    const app = client();
    const reject = async body => {
      const response = await app.post(endpoint).send(body).expect(401, {
        success: false, message: 'Invalid email or password',
      });
      expect(response.headers['set-cookie']).toBeUndefined();
    };
    await reject({ ...credentials, email: 'unknown@example.org' });
    await reject({ ...credentials, password: credentials.password.trim() });
    await User.updateOne({ email: credentials.email }, { isActive: false });
    try {
      await reject(credentials);
    } finally {
      await User.updateOne({ email: credentials.email }, { isActive: true });
    }
  }, 15000);

  test.runIf(process.env.TEST_REPLICA_PORT === process.env.TEST_MONGO_PORT)(
    'registered administrator receives a Secure cookie in production', async () => {
      const admin = { ...credentials, email: 'admin@example.org' };
      const registration = await client().post('/api/v1/organisations').send({
        admin: { ...admin, name: 'Jo' }, organisation: { name: 'Clinic', slug: 'clinic' },
      }).expect(201);
      const response = await client('production').post(endpoint).send(admin).expect(200);
      expect(response.body.data.user).toEqual(registration.body.data.user);
      checkCookie(response, true);
    }, 15000);
});
