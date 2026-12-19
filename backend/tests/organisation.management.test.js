const request = require('supertest');
const jwt = require('jsonwebtoken');
const { randomBytes, randomUUID } = require('node:crypto');
const createApp = require('../src/app');
const { connectDB, disconnectDB } = require('../src/config/db');
const User = require('../src/models/User');
const Organisation = require('../src/models/Organisation');

const key = randomBytes(32);
const origin = 'http://localhost:5173';
const app = createApp({ NODE_ENV: 'test', CLIENT_ORIGIN: origin, JWT_SECRET: key.toString('hex') });
const url = '/api/v1/organisations';
const cookie = user => 'queueless_session=' + jwt.sign({}, key, { subject: user.id, expiresIn: 3600 });

test('private details require login', async () => {
  await request(app).get(url + '/me').expect(401);
});

describe.runIf(process.env.TEST_MONGO_PORT)('organisation management', () => {
  const dbName = 'queueless_management_' + randomUUID().replaceAll('-', '');
  let a, b, inactive, customer, staff, impostor;
  async function account(name, role, organisation = null) {
    return User.create({ name, role, email: name + '@example.org', passwordHash: 'unused', organisation });
  }
  async function tenant(name, isActive = true) {
    const org = new Organisation({ name, slug: name.toLowerCase(), isActive, address: 'Pune' });
    const admin = await account(name, 'admin', org._id);
    org.owner = admin._id;
    await org.save();
    return { org, admin };
  }
  beforeAll(async () => {
    await connectDB(`mongodb://127.0.0.1:${Number(process.env.TEST_MONGO_PORT)}/${dbName}`);
    a = await tenant('Alpha');
    b = await tenant('Beta');
    inactive = await tenant('Closed', false);
    customer = await account('Customer', 'customer');
    staff = await account('Staff', 'staff', a.org._id);
    impostor = await account('Mismatch', 'admin', a.org._id);
  }, 15000);
  afterAll(async () => {
    try {
      if (User.db.name === dbName) await User.db.dropDatabase();
    } finally {
      await disconnectDB();
    }
  });

  const mine = user => request(app).get(url + '/me').set('Cookie', cookie(user));

  test('owners see their own record despite query parameters', async () => {
    for (const [own, other] of [[a, b], [b, a]]) {
      const reply = await mine(own.admin).query({ id: other.org.id }).expect('Cache-Control', 'no-store').expect(200);
      expect(reply.body.data.organisation).toMatchObject({
        id: own.org.id, owner: own.admin.id, isActive: true, createdAt: expect.any(String),
      });
      expect(reply.text).not.toContain(other.org.id);
    }
  });

  test('customers and staff cannot read owner details', async () => {
    for (const user of [customer, staff]) await mine(user).expect(403);
  });

  test('a mismatched owner or inactive organisation is hidden', async () => {
    for (const user of [impostor, inactive.admin]) await mine(user).expect(404);
  });

  const patch = (user, id = a.org.id) => request(app).patch(url + '/' + id).set('Cookie', cookie(user));

  test('partial updates preserve owner and omitted fields and normalise the slug', async () => {
    const reply = await patch(a.admin).set('Origin', origin)
      .send({ description: '  Walk in  ', slug: ' NEW-ALPHA ' }).expect(200);
    expect(reply.body.data.organisation).toMatchObject({
      name: 'Alpha', slug: 'new-alpha', owner: a.admin.id, description: 'Walk in', address: 'Pune',
    });
    expect((await Organisation.findById(a.org.id)).description).toBe('Walk in');
  });

  test('cross-tenant and unauthorised writes leave both records intact', async () => {
    const change = { name: 'Forbidden' };
    await request(app).patch(url + '/' + a.org.id).send(change).expect(401);
    for (const user of [customer, staff]) await patch(user).send(change).expect(403);
    await patch(a.admin, b.org.id).send(change).expect(404);
    await patch(b.admin, a.org.id).send(change).expect(404);
    await patch(impostor).send(change).expect(404);
    await patch(inactive.admin, inactive.org.id).send(change).expect(404);
    expect(await Organisation.countDocuments(change)).toBe(0);
  });

  test('a slug conflict rolls back the whole patch', async () => {
    await patch(a.admin).send({ slug: 'BETA', name: 'Changed' }).expect(409);
    expect((await Organisation.findById(a.org.id)).name).toBe('Alpha');
  });

  test('invalid IDs, fields and empty patches fail', async () => {
    await patch(a.admin, 'bad').send({ name: 'Test' }).expect(400);
    for (const body of [{}, { name: ' ' }, { slug: 'x--y' }, { owner: b.admin.id },
      { isActive: false }, { $set: { name: 'X' } }, { address: 'x'.repeat(301) }]) {
      await patch(a.admin).send(body).expect(400);
    }
  });

  test('rejects foreign origins and form writes', async () => {
    await patch(a.admin).set('Origin', 'https://other.example').send({ name: 'Test' }).expect(403);
    await patch(a.admin).type('form').send({ name: 'Test' }).expect(415);
  });

  test('public listings are active, ordered and paginated', async () => {
    const first = await request(app).get(url).query({ limit: 1 }).expect(200);
    expect(first.body.data.pagination).toEqual({ page: 1, limit: 1, total: 2 });
    expect(first.body.data.organisations.map(org => org.id)).toEqual([a.org.id]);
    const second = await request(app).get(url).query({ page: 2, limit: 1 }).expect(200);
    expect(second.body.data.organisations).toEqual([
      { id: b.org.id, name: 'Beta', slug: 'beta', address: 'Pune' },
    ]);
  });

  test('name and slug search is literal and case insensitive', async () => {
    const org = await Organisation.create({ name: 'Test (West)', slug: 'branch-one', owner: b.admin._id });
    try {
      for (const q of [' (WEST) ', 'BRANCH-ONE']) {
        const reply = await request(app).get(url).query({ q }).expect(200);
        expect(reply.body.data.organisations.map(item => item.id)).toEqual([org.id]);
      }
      const empty = await request(app).get(url).query({ q: '.*' }).expect(200);
      expect(empty.body.data.organisations).toEqual([]);
    } finally {
      await org.deleteOne();
    }
  });

  test('public profiles never contain owner-only data, even when signed in', async () => {
    const result = await request(app).get(url + '/' + b.org.id).set('Cookie', cookie(a.admin)).expect(200);
    expect(result.body.data.organisation).toEqual({
      id: b.org.id, name: 'Beta', slug: 'beta', address: 'Pune',
    });
    await request(app).get(url + '/' + inactive.org.id).expect(404);
    await request(app).get(url + '/' + '0'.repeat(24)).expect(404);
  });
});

test('malformed IDs and invalid discovery queries return 400', async () => {
  await request(app).get(url + '/not-an-id').expect(400);
  for (const query of [{ page: 0 }, { limit: 51 }, { q: 'a'.repeat(101) }, { owner: 'x' }, { q: ['a', 'b'] }]) {
    await request(app).get(url).query(query).expect(400);
  }
});
