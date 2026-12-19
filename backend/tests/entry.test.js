const { randomUUID, randomBytes } = require('node:crypto');
const request = require('supertest');
const jwt = require('jsonwebtoken');
const createApp = require('../src/app');
const { connectDB, disconnectDB } = require('../src/config/db');
const Queue = require('../src/models/Queue');
const QueueEntry = require('../src/models/QueueEntry');
const Organisation = require('../src/models/Organisation');
const User = require('../src/models/User');

const key = randomBytes(32);
const app = createApp({ NODE_ENV: 'test', CLIENT_ORIGIN: 'http://localhost:5173', JWT_SECRET: key.toString('hex') });
const api = '/api/v1';
const as = (user, method, path) => request(app)[method](api + path).set(
  'Cookie', 'queueless_session=' + jwt.sign({}, key, { subject: user.id, expiresIn: 3600 }),
);
const join = (user, queue) => as(user, 'post', '/queues/' + queue.id + '/join').send({});
const cancel = (user, id) => as(user, 'patch', '/entries/' + id + '/cancel').send({});
const detail = (user, id) => as(user, 'get', '/entries/' + id);
const entry = response => response.body.data.entry;

test('customer operations require a session and discovery validates its query first', async () => {
  const id = '507f1f77bcf86cd799439011';
  await request(app).get(api + '/queues/public?limit=51').expect(400);
  await request(app).post(api + '/queues/' + id + '/join').send({}).expect(401);
  await request(app).get(api + '/entries/my').expect(401);
  await request(app).get(api + '/entries/' + id).expect(401);
  await request(app).patch(api + '/entries/' + id + '/cancel').send({}).expect(401);
});

describe.runIf(process.env.TEST_REPLICA_PORT)('Phase 6 customer queue operations', () => {
  const dbName = 'queueless_entry_' + randomUUID().replaceAll('-', '');
  let org, otherOrg, a, b, admin, staff;
  const queue = (prefix, organisation = org, status = 'active') =>
    Queue.create({ name: prefix + ' desk', prefix, organisation: organisation.id, status });
  const member = (name, role, organisation) =>
    User.create({ name, email: name + '@example.org', passwordHash: 'unused', role, organisation });

  beforeAll(async () => {
    await connectDB(`mongodb://127.0.0.1:${Number(process.env.TEST_REPLICA_PORT)}/${dbName}`);
    org = new Organisation({ name: 'Clinic', slug: 'clinic' });
    a = await member('customer-a', 'customer');
    b = await member('customer-b', 'customer');
    admin = await member('owner', 'admin', org.id);
    staff = await member('staff', 'staff', org.id);
    org.owner = admin.id;
    await org.save();
    otherOrg = await Organisation.create({ name: 'College', slug: 'college', owner: admin.id });
  }, 20000);
  afterAll(async () => {
    try {
      if (QueueEntry.db.name === dbName) await QueueEntry.db.dropDatabase();
    } finally {
      await disconnectDB();
    }
  });

  test('public discovery lists only joinable queues with public fields and organisation filtering', async () => {
    const hidden = await Organisation.create({ name: 'Closed', slug: 'closed', owner: admin.id, isActive: false });
    const open = await queue('OP');
    const paused = await queue('PA', org, 'paused');
    const inactive = await queue('IN', org, 'inactive');
    const hiddenQueue = await queue('HI', hidden);
    await queue('OT', otherOrg);

    const reply = await request(app).get(api + '/queues/public?organisation=' + org.id + '&limit=1').expect(200);
    expect(reply.body.data.pagination).toEqual({ page: 1, limit: 1, total: 1 });
    expect(reply.body.data.queues[0]).toEqual({
      id: open.id, name: open.name, description: '', prefix: 'OP', status: 'active',
      organisation: { id: org.id, name: org.name, slug: org.slug },
    });
    const all = await request(app).get(api + '/queues/public').expect(200);
    for (const unavailable of [paused, inactive, hiddenQueue]) {
      expect(all.body.data.queues.map(item => item.id)).not.toContain(unavailable.id);
    }
    await join(a, paused).expect(409);
    await join(a, inactive).expect(404);
    await join(a, hiddenQueue).expect(404);
    expect((await Queue.findById(paused.id)).nextTokenNumber).toBe(1);
  });

  test('join derives identity, organisation, status and token on the server', async () => {
    const desk = await queue('ID', otherOrg);
    const path = '/queues/' + desk.id + '/join';
    await as(a, 'post', path).send({ customer: b.id, tokenNumber: 88 }).expect(400);
    await as(a, 'post', path).set('Origin', 'https://example.org').send({}).expect(403);
    await as(a, 'post', path).type('text').send('{}').expect(415);
    await as(a, 'post', '/queues/no/join').send({}).expect(400);
    await join(admin, desk).expect(403);
    await join(staff, desk).expect(403);
    const issued = entry(await join(a, desk).expect('Cache-Control', 'no-store').expect(201));
    expect(issued).toMatchObject({ queue: desk.id, organisation: otherOrg.id, tokenNumber: 1, token: 'ID001', status: 'waiting' });
    expect(String((await QueueEntry.findById(issued.id)).customer)).toBe(a.id);
    await Queue.updateOne({ _id: desk.id }, { prefix: 'NEW' });
    expect(entry(await detail(a, issued.id).expect(200)).token).toBe('ID001');
    expect(entry(await join(b, desk).expect(201)).token).toBe('NEW002');
  });

  test('parallel joins allocate distinct consecutive tokens to different customers', async () => {
    const desk = await queue('CC');
    const customers = [a, b, ...await Promise.all(Array.from({ length: 4 }, (_, i) => member('parallel-' + i, 'customer')))];
    const replies = await Promise.all(customers.map(user => join(user, desk).expect(201)));
    expect(replies.map(reply => entry(reply).tokenNumber).sort((x, y) => x - y)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(await QueueEntry.countDocuments({ queue: desk.id })).toBe(6);
    expect((await Queue.findById(desk.id)).nextTokenNumber).toBe(7);
    const example = await QueueEntry.findOne({ queue: desk.id, tokenNumber: 1 }).lean();
    await expect(QueueEntry.create({
      queue: desk.id, organisation: org.id, customer: a.id, tokenNumber: 1, tokenPrefix: 'CC', status: 'cancelled',
    })).rejects.toMatchObject({ code: 11000, keyPattern: { queue: 1, tokenNumber: 1 } });
    expect(example.tokenPrefix).toBe('CC');
  });

  test('parallel duplicate joins roll back the unused number and allow a join after cancellation', async () => {
    const desk = await queue('DU');
    const replies = await Promise.all([join(a, desk), join(a, desk)]);
    expect(replies.map(reply => reply.status).sort()).toEqual([201, 409]);
    const issued = entry(replies.find(reply => reply.status === 201));
    expect((await Queue.findById(desk.id)).nextTokenNumber).toBe(2);
    await cancel(a, issued.id).expect(200);
    expect(entry(await join(a, desk).expect(201)).tokenNumber).toBe(2);
  });

  test('position counts only waiting entries ahead and shows the called token separately', async () => {
    const desk = await queue('PS');
    const first = entry(await join(a, desk).expect(201));
    const second = entry(await join(b, desk).expect(201));
    expect(entry(await detail(b, second.id).expect(200))).toMatchObject({ position: 2, currentlyServing: null });
    await QueueEntry.updateOne({ _id: first.id }, { status: 'called', calledAt: new Date() });
    expect(entry(await detail(b, second.id).expect(200))).toMatchObject({ position: 1, currentlyServing: first.token });
    expect(entry(await detail(a, first.id).expect(200)).position).toBeNull();
    await join(a, desk).expect(409);
    await cancel(a, first.id).expect(409);
    await QueueEntry.updateOne({ _id: first.id }, { status: 'skipped' });
    expect(entry(await detail(b, second.id).expect(200))).toMatchObject({ position: 1, currentlyServing: null });
    const rejoined = entry(await join(a, desk).expect(201));
    expect(entry(await detail(a, rejoined.id).expect(200)).position).toBe(2);
    const cancellations = await Promise.all([cancel(b, second.id), cancel(b, second.id)]);
    expect(cancellations.map(reply => reply.status).sort()).toEqual([200, 409]);
    expect(entry(await detail(a, rejoined.id).expect(200)).position).toBe(1);
  });

  test('detail, cancellation and history expose only the signed-in customer’s own entries', async () => {
    const desk = await queue('HX');
    const foreign = entry(await join(a, desk).expect(201));
    const own = entry(await join(b, desk).expect(201));
    await detail(b, foreign.id).expect(404);
    await cancel(b, foreign.id).expect(404);
    await detail(b, 'bad-id').expect(400);
    await cancel(b, own.id).expect(200);
    const cancelled = entry(await detail(b, own.id).expect(200));
    expect(cancelled).toMatchObject({ status: 'cancelled', position: null, cancelledAt: expect.any(String) });
    const history = await as(b, 'get', '/entries/my?page=1&limit=1').expect(200);
    expect(history.body.data.entries).toHaveLength(1);
    expect(history.body.data.entries[0]).toMatchObject({ id: own.id, status: 'cancelled' });
    await as(admin, 'get', '/entries/my').expect(403);
    await as(b, 'get', '/entries/my?limit=51').expect(400);
  });
});
