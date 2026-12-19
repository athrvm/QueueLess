const request = require('supertest');
const bcrypt = require('bcrypt');
const { randomUUID } = require('node:crypto');
const createApp = require('../src/app');
const User = require('../src/models/User');
const { connectDB, disconnectDB } = require('../src/config/db');

const valid = { name: '  Sam Rai  ', email: ' Sam@Example.org ', password: ' a password ' };
const endpoint = '/api/v1/auth/register';
const makeClient = () => request(createApp({ NODE_ENV: 'test', CLIENT_ORIGIN: 'http://localhost:5173' }));
afterEach(() => vi.restoreAllMocks());

test.each([
  { name: '  ' }, { name: 'a'.repeat(101) }, { email: 'bad' }, { email: { $ne: null } },
  { password: undefined }, { password: 'short' }, { password: ' '.repeat(12) },
  { password: 'é'.repeat(37) }, { role: 'admin' }, { role: 'staff' },
  { organisation: '123' }, { isActive: false }, { passwordHash: 'injected' },
])('rejects invalid or privileged fields %# before hashing', async changes => {
  const hash = vi.spyOn(bcrypt, 'hash');
  const response = await makeClient().post(endpoint).send({ ...valid, ...changes }).expect(400);
  expect(response.body.success).toBe(false);
  expect(response.text).not.toContain(valid.password);
  expect(hash).not.toHaveBeenCalled();
});

test('limits a client after ten attempts', async () => {
  const client = makeClient();
  for (let i = 0; i < 10; i++) await client.post(endpoint).send({}).expect(400);
  await client.post(endpoint).send({}).expect(429).expect('Retry-After', /\d+/);
});

test('unexpected write failures do not expose driver details', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(User, 'create').mockRejectedValue(new Error('private database details'));
  await makeClient().post(endpoint).send(valid).expect(500, {
    success: false, message: 'Internal server error',
  });
});

describe.runIf(process.env.TEST_MONGO_PORT)('local MongoDB registration', () => {
  const client = makeClient();
  const dbName = 'queueless_test_' + randomUUID().replaceAll('-', '');
  beforeAll(async () => {
    const port = Number(process.env.TEST_MONGO_PORT);
    await connectDB(`mongodb://127.0.0.1:${port}/${dbName}`);
  }, 15000);
  afterAll(async () => {
    try {
      if (User.db.name === dbName) await User.db.dropDatabase();
    } finally {
      await disconnectDB();
    }
  });

  test('stores a salted hash and returns only public customer fields', async () => {
    const response = await client.post(endpoint).send(valid).expect(201);
    const user = await User.findOne({ email: 'sam@example.org' });
    expect(user.passwordHash).toBeUndefined();
    expect(user.organisation).toBeNull();
    expect(user.isActive).toBe(true);
    expect(response.headers['set-cookie']).toBeUndefined();
    expect(response.body).toEqual({
      success: true, message: 'Customer registered',
      data: { user: { id: user.id, name: 'Sam Rai', email: 'sam@example.org', role: 'customer' } },
    });
    const raw = await User.collection.findOne({ _id: user._id });
    expect(raw).not.toHaveProperty('password');
    expect(bcrypt.getRounds(raw.passwordHash)).toBe(12);
    expect(await bcrypt.compare(valid.password, raw.passwordHash)).toBe(true);
    expect(await bcrypt.compare(valid.password.trim(), raw.passwordHash)).toBe(false);
  }, 15000);

  test('accepts exactly 72 UTF-8 bytes', async () => {
    await client.post(endpoint).send({ ...valid, email: 'edge@example.org', password: 'é'.repeat(36) })
      .expect(201);
  });

  test('concurrent normalised duplicates produce one account', async () => {
    const emails = ['RACE@example.org', ' race@example.org ', 'race@EXAMPLE.org'];
    const replies = await Promise.all(emails.map(email => client.post(endpoint).send({ ...valid, email })));
    expect(replies.map(r => r.status).sort()).toEqual([201, 409, 409]);
    expect(await User.countDocuments({ email: 'race@example.org' })).toBe(1);
  }, 15000);
});
