const { randomUUID, randomBytes } = require('node:crypto');
const request = require('supertest');
const jwt = require('jsonwebtoken');
const createApp = require('../src/app');
const { connectDB, disconnectDB } = require('../src/config/db');
const Queue = require('../src/models/Queue');
const User = require('../src/models/User');
const Organisation = require('../src/models/Organisation');
const { createQueue, updateQueue, queueStatus } = require('../src/validators/queue.validator');

const secret = randomBytes(32).toString('hex');
const app = createApp({ NODE_ENV: 'test', CLIENT_ORIGIN: 'http://localhost:5173', JWT_SECRET: secret });
const url = '/api/v1/queues';
const cookie = user => 'queueless_session=' + jwt.sign({}, Buffer.from(secret, 'hex'), { subject: user.id, expiresIn: 3600 });
const as = (user, method, path = url) => request(app)[method](path).set('Cookie', cookie(user));

test('5.1 queue model defaults and validation', async () => {
  const queue = new Queue({ name: 'Reception', prefix: 'rc', organisation: new Queue()._id });
  await expect(queue.validate()).resolves.toBeUndefined();
  expect(queue).toMatchObject({ prefix: 'RC', status: 'active', nextTokenNumber: 1 });
  queue.nextTokenNumber = 1.5;
  await expect(queue.validate()).rejects.toMatchObject({ errors: { nextTokenNumber: expect.any(Error) } });
});
test('5.2 and 5.5 queue input excludes server-controlled fields', () => {
  expect(createQueue.parse({ name: ' Intake ', prefix: ' in ' })).toEqual({ name: 'Intake', prefix: 'IN' });
  for (const fields of [{}, { status: 'paused' }, { organisation: 'other' }, { nextTokenNumber: 9 }, { prefix: 'A1' }]) {
    expect(updateQueue.safeParse(fields).success).toBe(false);
  }
  expect(queueStatus.safeParse({ status: 'inactive' }).success).toBe(false);
});
test('5.7 requires a session for every management endpoint', async () => {
  for (const [method, path] of [['post', url], ['get', url], ['get', url + '/id'],
    ['patch', url + '/id'], ['patch', url + '/id/status']]) {
    await request(app)[method](path).expect(401);
  }
});

describe.runIf(process.env.TEST_MONGO_PORT)('queue management with MongoDB', () => {
  const dbName = 'queueless_queue_' + randomUUID().replaceAll('-', '');
  let a, b, customer, staff;
  const create = (user, prefix) => as(user, 'post').send({ name: 'Reception', prefix });
  async function member(name, role, organisation) {
    return User.create({ name, email: name + '@example.org', passwordHash: 'unused', role, organisation });
  }
  async function owner(name) {
    const org = new Organisation({ name, slug: name });
    const admin = await member(name, 'admin', org.id);
    org.owner = admin.id;
    await org.save();
    return admin;
  }
  beforeAll(async () => {
    await connectDB(`mongodb://127.0.0.1:${Number(process.env.TEST_MONGO_PORT)}/${dbName}`);
    a = await owner('alpha');
    b = await owner('beta');
    staff = await member('staff', 'staff', a.organisation);
    customer = await member('customer', 'customer');
  }, 20000);
  afterAll(async () => {
    try {
      if (Queue.db.name === dbName) await Queue.db.dropDatabase();
    } finally {
      await disconnectDB();
    }
  });

  test('5.2 creates queues, scopes prefix uniqueness and handles concurrent duplicates', async () => {
    const results = await Promise.all([create(a, 'ab'), create(a, 'AB')]);
    expect(results.map(result => result.status).sort()).toEqual([201, 409]);
    const { queue } = results.find(result => result.status === 201).body.data;
    expect(queue).toMatchObject({ organisation: String(a.organisation), status: 'active', nextTokenNumber: 1, prefix: 'AB' });
    await create(b, 'AB').expect(201);
    await as(a, 'post').send({ name: 'Wrong tenant', prefix: 'Q', organisation: b.organisation }).expect(400);
    await create(a, 'OR').set('Origin', 'https://example.org').expect(403);
    await as(a, 'post').type('text').send('queue').expect(415);
  });

  test('5.3 and 5.4 paginates the owner directory and returns scoped detail', async () => {
    const { body } = await create(a, 'CD').expect(201);
    const { id } = body.data.queue;
    const reply = await as(a, 'get', url + '?page=1&limit=1').expect(200);
    expect(reply.body.data.queues).toHaveLength(1);
    expect(reply.body.data.queues[0].organisation).toBe(String(a.organisation));
    expect(reply.body.data.pagination).toMatchObject({ page: 1, limit: 1 });
    expect((await as(a, 'get', url + '/' + id).expect(200)).body.data.queue).toEqual(body.data.queue);
    await as(a, 'get', url + '?limit=51').expect(400);
    await as(a, 'get', url + '/invalid').expect(400);
  });

  test('5.5 validates partial updates and preserves fields on conflict', async () => {
    await create(a, 'EF').expect(201);
    const { body } = await create(a, 'GH').expect(201);
    const path = url + '/' + body.data.queue.id;
    await as(a, 'patch', path).send({ name: 'Changed', prefix: 'ef' }).expect(409);
    await as(a, 'patch', path).send({ status: 'paused' }).expect(400);
    expect((await as(a, 'get', path)).body.data.queue.name).toBe('Reception');
    const changed = await as(a, 'patch', path).send({ description: 'New details' }).expect(200);
    expect(changed.body.data.queue).toMatchObject({ name: 'Reception', prefix: 'GH', description: 'New details' });
  });

  test('5.6 pause and resume, allow retries and reject inactive queues', async () => {
    const { body } = await create(a, 'IJ').expect(201);
    const { id } = body.data.queue;
    const setStatus = status => as(a, 'patch', url + '/' + id + '/status').send({ status });
    for (const status of ['paused', 'paused', 'active']) {
      expect((await setStatus(status).expect(200)).body.data.queue.status).toBe(status);
    }
    await setStatus('inactive').expect(400);
    await Queue.updateOne({ _id: id }, { status: 'inactive' });
    await setStatus('active').expect(409);
  });

  test('5.7 rejects foreign IDs, non-owners, inactive and mismatched organisations', async () => {
    const { body } = await create(a, 'KL').expect(201);
    const path = url + '/' + body.data.queue.id;
    await as(b, 'get', path).expect(404);
    await as(b, 'patch', path).send({ name: 'Foreign' }).expect(404);
    await as(b, 'patch', path + '/status').send({ status: 'paused' }).expect(404);
    for (const user of [staff, customer]) {
      await as(user, 'get').expect(403);
      await create(user, 'Q').expect(403);
    }
    const directory = await as(b, 'get').expect(200);
    expect(directory.body.data.queues.every(queue => queue.organisation === String(b.organisation))).toBe(true);
    const otherAdmin = await member('other', 'admin', a.organisation);
    await as(otherAdmin, 'get').expect(404);
    await Organisation.updateOne({ _id: b.organisation }, { isActive: false });
    await as(b, 'get').expect(404);
    expect((await as(a, 'get', path)).body.data.queue).toEqual(body.data.queue);
  });
});
