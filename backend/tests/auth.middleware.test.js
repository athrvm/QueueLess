const jwt = require('jsonwebtoken');
const request = require('supertest');
const { randomBytes, randomUUID } = require('node:crypto');
const createApp = require('../src/app');
const { connectDB, disconnectDB } = require('../src/config/db');
const User = require('../src/models/User');

const key = randomBytes(32);
const config = { NODE_ENV: 'test', CLIENT_ORIGIN: 'http://localhost:5173', JWT_SECRET: key.toString('hex') };
const path = '/api/v1/auth/me';
const app = createApp(config);
const profile = user => ({ success: true, message: 'Current user retrieved', data: { user } });

const unauthorised = { success: false, message: 'Authentication required' };
const now = Math.floor(Date.now() / 1000);
const claims = { sub: randomBytes(12).toString('hex'), iat: now, exp: now + 3600 };
const sign = (changes = {}) => jwt.sign({ ...claims, ...changes }, key);
const cookie = token => 'queueless_session=' + token;
afterEach(() => vi.restoreAllMocks());

test.each([
  ['missing', 'other=abc'],
  ['empty', cookie('')],
  ['malformed', cookie('not-a-token')],
  ['JSON cookie', cookie('j:%7B%7D')],
  ['wrong key', cookie(jwt.sign(claims, randomBytes(32)))],
  ['unexpected algorithm', cookie(jwt.sign(claims, key, { algorithm: 'HS384' }))],
  ['expired', cookie(sign({ exp: now - 1 }))],
  ['missing expiry', cookie(jwt.sign({ sub: claims.sub }, key))],
  ['missing issue time', cookie(jwt.sign(claims, key, { noTimestamp: true }))],
  ['future issue time', cookie(sign({ iat: now + 600 }))],
  ['not yet valid', cookie(sign({ nbf: now + 600 }))],
  ['older than one hour', cookie(sign({ iat: now - 3700 }))],
  ['invalid subject', cookie(sign({ sub: 'bad-id' }))],
  ['non-string subject', cookie(sign({ sub: [claims.sub] }))],
])('rejects %s before querying the database', async (_, value) => {
  const lookup = vi.spyOn(User, 'findOne');
  await request(app).get(path).set('Cookie', value).expect('Cache-Control', 'no-store')
    .expect(401, unauthorised);
  expect(lookup).not.toHaveBeenCalled();
});

test('a bearer header alone does not authenticate a request', async () => {
  await request(app).get(path).set('Authorization', 'Bearer ' + sign()).expect(401, unauthorised);
});

test('database errors reach the sanitised error handler', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(User, 'findOne').mockImplementation(() => { throw new Error('private database details'); });
  await request(app).get(path).set('Cookie', cookie(sign()))
    .expect(500, { success: false, message: 'Internal server error' });
});

test('the production router does not expose the test route', async () => {
  await request(app).get('/api/v1/private-test').expect(404);
});

test('a client without a cookie cannot select a user by ID', async () => {
  await request(app).get(path).query({ id: claims.sub }).expect(401, unauthorised);
});

describe.runIf(process.env.TEST_MONGO_PORT)('session lifecycle', () => {
  const dbName = 'queueless_auth_' + randomUUID().replaceAll('-', '');
  const credentials = { email: 'session@example.org', password: 'Sample only 2026!' };
  const agent = request.agent(app);
  let user;
  beforeAll(async () => {
    const port = Number(process.env.TEST_MONGO_PORT);
    await connectDB(`mongodb://127.0.0.1:${port}/${dbName}`);
    await agent.post('/api/v1/auth/register').send({ ...credentials, name: 'Sam' }).expect(201);
    const response = await agent.post('/api/v1/auth/login').send(credentials).expect(200);
    user = response.body.data.user;
  }, 15000);
  afterAll(async () => {
    try {
      if (User.db.name === dbName) await User.db.dropDatabase();
    } finally {
      await disconnectDB();
    }
  });

  test('login cookie authenticates and exposes only public fields', async () => {
    const expected = profile({
      id: user.id, name: 'Sam', email: credentials.email, role: 'customer', organisation: null,
    });
    const lookup = vi.spyOn(User, 'findOne');
    const response = await agent.get(path).expect('Cache-Control', 'no-store').expect(200, expected);
    expect(lookup).toHaveBeenCalledTimes(1);
    expect(response.headers['set-cookie']).toBeUndefined();
    await agent.get(path).query({ id: claims.sub, role: 'admin' }).expect(200, expected);
  });

  test.runIf(process.env.TEST_REPLICA_PORT === process.env.TEST_MONGO_PORT)(
    'an administrator sees their own organisation and cannot switch accounts by query', async () => {
      const admin = request.agent(app);
      const login = { ...credentials, email: 'admin@example.org' };
      const registration = await admin.post('/api/v1/organisations').send({
        admin: { ...login, name: 'Jo' }, organisation: { name: 'Clinic', slug: 'clinic' },
      }).expect(201);
      await admin.get(path).expect(401, unauthorised);
      await admin.post('/api/v1/auth/login').send(login).expect(200);
      const { data } = registration.body;
      await admin.get(path).query({ id: user.id }).expect(200, profile({
        id: data.user.id, name: 'Jo', email: login.email, role: 'admin', organisation: data.organisation.id,
      }));
      await agent.get(path).query({ id: data.user.id }).expect(200, profile(user));
    }, 15000);

  test('only an accepted logout clears the current client session', async () => {
    const browser = request.agent(app);
    await browser.get(path).expect(401, unauthorised);
    await browser.post('/api/v1/auth/login').send(credentials).expect(200);
    await browser.get(path).expect(200, profile(user));
    await browser.post('/api/v1/auth/logout').set('Origin', 'https://untrusted.example').send({}).expect(403);
    await browser.get(path).expect(200, profile(user));
    await browser.post('/api/v1/auth/logout').set('Origin', config.CLIENT_ORIGIN).expect(200);
    await browser.get(path).expect(401, unauthorised);
    await browser.post('/api/v1/auth/logout').send({}).expect(200);
    await agent.get(path).expect(200, profile(user));
  }, 15000);

  test('identity reflects database changes and ignores extra role claims', async () => {
    await User.updateOne({ _id: user.id }, { name: 'Updated' });
    try {
      const expected = profile({ ...user, name: 'Updated' });
      await agent.get(path).expect(200, expected);
      const token = sign({ sub: user.id, role: 'admin', organisation: claims.sub });
      await request(app).get(path).set('Cookie', cookie(token)).expect(200, expected);
    } finally {
      await User.updateOne({ _id: user.id }, { name: user.name });
    }
  });

  test('deactivation blocks the existing session immediately', async () => {
    await User.updateOne({ _id: user.id }, { isActive: false });
    try {
      await agent.get(path).expect(401, unauthorised);
    } finally {
      await User.updateOne({ _id: user.id }, { isActive: true });
    }
  });

  test('a valid token for a missing account is rejected', async () => {
    await request(app).get(path).set('Cookie', cookie(sign())).expect(401, unauthorised);
  });
});
