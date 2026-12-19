const request = require('supertest');
const bcrypt = require('bcrypt');
const { randomUUID } = require('node:crypto');
const createApp = require('../src/app');
const User = require('../src/models/User');
const Organisation = require('../src/models/Organisation');
const { connectDB, disconnectDB } = require('../src/config/db');

const endpoint = '/api/v1/organisations';
const admin = { name: ' Jo Rai ', email: ' Jo@Example.org ', password: 'Example only 123!' };
const organisation = { name: ' ABC Clinic ', slug: ' ABC-Clinic ', address: ' Pune ', description: ' Clinic ' };
const valid = { admin, organisation };
const client = () => request(createApp({ NODE_ENV: 'test', CLIENT_ORIGIN: 'http://localhost:5173' }));
afterEach(() => vi.restoreAllMocks());

test.each([
  { admin }, { organisation }, { ...valid, role: 'admin' },
  ...[{ role: 'staff' }, { email: 'bad' }, { password: 'short' }, { organisation: 'x' }]
    .map(fields => ({ admin: { ...admin, ...fields }, organisation })),
  ...[{ name: ' ' }, { slug: '' }, { slug: 'bad--slug' }, { slug: '../clinic' },
    { owner: 'injected' }, { isActive: false }, { address: 'a'.repeat(301) },
    { description: 'd'.repeat(1001) }]
    .map(fields => ({ admin, organisation: { ...organisation, ...fields } })),
])('rejects invalid registration %# before hashing', async body => {
  const hash = vi.spyOn(bcrypt, 'hash');
  const reply = await client().post(endpoint).send(body).expect(400);
  expect(reply.body.errors.length).toBeGreaterThan(0);
  expect(reply.text).not.toContain(admin.password);
  expect(hash).not.toHaveBeenCalled();
});

test('both registration endpoints share the same IP limit', async () => {
  const agent = client();
  for (let i = 0; i < 10; i++) await agent.post('/api/v1/auth/register').send({}).expect(400);
  await agent.post(endpoint).send(valid).expect(429);
});

describe.runIf(process.env.TEST_REPLICA_PORT)('organisation transactions', () => {
  const dbName = 'queueless_org_test_' + randomUUID().replaceAll('-', '');
  beforeAll(async () => {
    const port = Number(process.env.TEST_REPLICA_PORT);
    await connectDB(`mongodb://127.0.0.1:${port}/${dbName}`);
  }, 15000);
  afterAll(async () => {
    try {
      if (User.db.name === dbName) await User.db.dropDatabase();
    } finally {
      await disconnectDB();
    }
  });

  test('creates linked records, normalises fields and excludes credentials', async () => {
    const response = await client().post(endpoint).send(valid).expect(201);
    const org = await Organisation.findOne({ slug: 'abc-clinic' });
    const user = await User.findById(org.owner).select('+passwordHash');
    expect(user.organisation.toString()).toBe(org.id);
    expect(user.role).toBe('admin');
    expect(user.isActive && org.isActive).toBe(true);
    expect(org.address).toBe('Pune');
    expect(org.description).toBe('Clinic');
    expect(await bcrypt.compare(admin.password, user.passwordHash)).toBe(true);
    expect(response.headers['set-cookie']).toBeUndefined();
    expect(response.body.data).toEqual({
      user: { id: user.id, name: 'Jo Rai', email: 'jo@example.org', role: 'admin', organisation: org.id },
      organisation: { id: org.id, name: 'ABC Clinic', slug: 'abc-clinic', owner: user.id },
    });
  }, 15000);

  test('an existing customer email cannot be promoted', async () => {
    const email = 'customer@example.org';
    await client().post('/api/v1/auth/register').send({ ...admin, email }).expect(201);
    await client().post(endpoint).send({
      admin: { ...admin, email: email.toUpperCase() }, organisation: { name: 'Other', slug: 'other' },
    }).expect(409);
    expect(await Organisation.exists({ slug: 'other' })).toBeNull();
    expect((await User.findOne({ email })).role).toBe('customer');
  }, 15000);

  test('a duplicate slug rolls back the new admin', async () => {
    const org = { name: 'Dental', slug: 'dental' };
    const register = (email, slug) => client().post(endpoint).send({
      admin: { ...admin, email }, organisation: { ...org, slug },
    });
    await register('first@example.org', org.slug).expect(201);
    await register('second@example.org', ' DENTAL ').expect(409);
    expect(await User.exists({ email: 'second@example.org' })).toBeNull();
    expect(await Organisation.countDocuments({ slug: org.slug })).toBe(1);
  }, 15000);

  test('simultaneous slug claims leave one linked pair', async () => {
    const emails = ['a@example.org', 'b@example.org'];
    const replies = await Promise.all(emails.map(email => client().post(endpoint).send({
      admin: { ...admin, email }, organisation: { name: 'College', slug: 'college' },
    })));
    expect(replies.map(r => r.status).sort()).toEqual([201, 409]);
    const users = await User.find({ email: { $in: emails } });
    expect(users).toHaveLength(1);
    const org = await Organisation.findOne({ slug: 'college' });
    expect(org.owner.toString()).toBe(users[0].id);
    expect(users[0].organisation.toString()).toBe(org.id);
  }, 15000);
});
