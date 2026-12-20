const { randomBytes, randomUUID } = require('node:crypto');
const request = require('supertest');
const jwt = require('jsonwebtoken');
const createApp = require('../src/app');
const { connectDB, disconnectDB } = require('../src/config/db');
const Organisation = require('../src/models/Organisation');
const User = require('../src/models/User');
const Queue = require('../src/models/Queue');
const QueueEntry = require('../src/models/QueueEntry');
const QueueEvent = require('../src/models/QueueEvent');

const key = randomBytes(32);
const app = createApp({ NODE_ENV: 'test', CLIENT_ORIGIN: 'http://localhost:5173', JWT_SECRET: key.toString('hex') });
const api = '/api/v1';
const as = (user, method, path) => request(app)[method](api + path).set(
  'Cookie', 'queueless_session=' + jwt.sign({}, key, { subject: user.id, expiresIn: 3600 }),
);
const call = (user, queue) => as(user, 'post', '/queues/' + queue.id + '/call-next').send({});
const finish = (user, entry, operation) => as(user, 'patch', '/entries/' + entry.id + '/' + operation).send({});
const assign = (owner, queue, staffIds) => as(owner, 'patch', '/queues/' + queue.id + '/staff').send({ staffIds });
const readQueue = (user, queue, path) => as(user, 'get', '/queues/' + queue.id + '/' + path);

test('operations and assignment views require a session', async () => {
  const id = '507f191e810c19729de860ea';
  for (const [method, path] of [
    ['get', '/queues/assigned'], ['patch', '/queues/' + id + '/staff'],
    ['get', '/queues/' + id + '/entries'], ['get', '/queues/' + id + '/statistics'],
    ['get', '/queues/' + id + '/events'], ['post', '/queues/' + id + '/call-next'],
    ['patch', '/entries/' + id + '/complete'], ['patch', '/entries/' + id + '/skip'],
  ]) {
    await request(app)[method](api + path).expect(401);
  }
});

describe.runIf(process.env.TEST_REPLICA_PORT)('Phase 7 staff queue operations', () => {
  const dbName = 'queueless_ops_' + randomUUID().replaceAll('-', '');
  let org, owner, staff, colleague, unassigned, foreign, customer, anotherCustomer;

  const member = (name, role, organisation) =>
    User.create({ name, email: name + '@example.org', passwordHash: 'unused', role, organisation });

  async function tenant(name) {
    const organisation = new Organisation({ name, slug: name });
    const admin = await member(name + '-owner', 'admin', organisation.id);
    organisation.owner = admin.id;
    await organisation.save();
    return { organisation, admin };
  }

  const queue = (prefix, overrides = {}) => Queue.create({
    name: prefix + ' queue', organisation: org.id, prefix, assignedStaff: [staff.id, colleague.id], ...overrides,
  });

  const ticket = (desk, tokenNumber, account = customer, status = 'waiting') => QueueEntry.create({
    queue: desk.id, organisation: desk.organisation, customer: account.id, tokenNumber, tokenPrefix: desk.prefix, status,
  });

  beforeAll(async () => {
    await connectDB(`mongodb://127.0.0.1:${Number(process.env.TEST_REPLICA_PORT)}/${dbName}`);
    ({ organisation: org, admin: owner } = await tenant('clinic'));
    const other = await tenant('college');
    staff = await member('staff', 'staff', org.id);
    colleague = await member('colleague', 'staff', org.id);
    unassigned = await member('unassigned', 'staff', org.id);
    foreign = await member('foreign', 'staff', other.organisation.id);
    customer = await member('customer', 'customer');
    anotherCustomer = await member('another-customer', 'customer');
  }, 20000);

  afterAll(async () => {
    try {
      if (Queue.db.name === dbName) await Queue.db.dropDatabase();
    } finally {
      await disconnectDB();
    }
  });

  test('assignment is owner-only and excludes foreign, inactive and duplicate staff', async () => {
    const desk = await queue('AS', { assignedStaff: [] });
    const inactive = await member('inactive', 'staff', org.id);
    inactive.isActive = false;
    await inactive.save();
    await assign(staff, desk, [staff.id]).expect(403);
    for (const ids of [[foreign.id], [inactive.id], [owner.id], [staff.id, staff.id]]) {
      await assign(owner, desk, ids).expect(400);
    }
    await readQueue(staff, desk, 'entries').expect(404);
    const applied = await assign(owner, desk, [staff.id]).expect(200);
    expect(applied.body.data.queue.staffIds).toEqual([staff.id]);
    const list = await as(staff, 'get', '/queues/assigned').expect(200);
    expect(list.body.data.queues.map(item => item.id)).toContain(desk.id);
    await readQueue(staff, desk, 'entries').expect(200);
    await assign(owner, desk, []).expect(200);
    await readQueue(staff, desk, 'entries').expect(404);
  });

  test('lists waiting entries in ticket order, with pagination and minimal customer data', async () => {
    const desk = await queue('LI');
    await ticket(desk, 3);
    const first = await ticket(desk, 2, anotherCustomer);
    await ticket(desk, 1, customer, 'cancelled');
    const reply = await readQueue(staff, desk, 'entries?limit=1').expect(200);
    expect(reply.body.data.pagination).toEqual({ page: 1, limit: 1, total: 2 });
    expect(reply.body.data.entries[0]).toMatchObject({
      id: first.id, status: 'waiting', customer: { id: anotherCustomer.id, name: anotherCustomer.name },
    });
    expect(reply.body.data.entries[0].customer).not.toHaveProperty('email');
    expect((await readQueue(staff, desk, 'entries?status=all').expect(200)).body.data.entries).toHaveLength(3);
    await readQueue(staff, desk, 'entries?status=unknown').expect(400);
    await readQueue(customer, desk, 'entries').expect(403);
  });

  test('call next selects earliest waiting ticket and empty queues return a null entry', async () => {
    const desk = await queue('CL');
    expect((await call(staff, desk).expect(200)).body.data.entry).toBeNull();
    await ticket(desk, 2);
    const first = await ticket(desk, 1, anotherCustomer);
    const reply = await call(staff, desk).expect(200);
    expect(reply.body.data.entry).toMatchObject({ id: first.id, status: 'called', calledAt: expect.any(String) });
    expect(await QueueEvent.countDocuments({ entry: first.id, action: 'called', performedBy: staff.id })).toBe(1);
    await call(staff, desk).expect(409);
    const view = await as(anotherCustomer, 'get', '/entries/' + first.id).expect(200);
    expect(view.body.data.entry).toMatchObject({ position: null, currentlyServing: first.tokenPrefix + '001' });
  });

  test('simultaneous calls by two assigned staff claim one ticket and write one audit event', async () => {
    const desk = await queue('CC');
    const first = await ticket(desk, 1);
    const second = await ticket(desk, 2, anotherCustomer);
    const replies = await Promise.all([call(staff, desk), call(colleague, desk)]);
    expect(replies.map(reply => reply.status).sort()).toEqual([200, 409]);
    expect((await QueueEntry.findById(first.id)).status).toBe('called');
    expect((await QueueEntry.findById(second.id)).status).toBe('waiting');
    expect(await QueueEvent.countDocuments({ queue: desk.id })).toBe(1);
    await expect(QueueEntry.updateOne({ _id: second.id }, { status: 'called' }))
      .rejects.toMatchObject({ code: 11000, keyPattern: { queue: 1 } });
  });

  test('completes called tickets while paused and skips the next called ticket after resuming', async () => {
    const desk = await queue('CS');
    const first = await ticket(desk, 1);
    const second = await ticket(desk, 2, anotherCustomer);
    await call(staff, desk).expect(200);
    await Queue.updateOne({ _id: desk.id }, { status: 'paused' });
    await call(staff, desk).expect(409);
    const board = api + '/queues/' + desk.id + '/display';
    const publicView = await request(app).get(board).expect(200);
    expect(publicView.body.data).toEqual({
      name: desk.name, organisation: org.name, status: 'paused',
      waiting: 1, currentlyServing: 'CS001', recent: [],
    });
    const completed = await finish(staff, first, 'complete').expect(200);
    expect(completed.body.data.entry).toMatchObject({ status: 'completed', completedAt: expect.any(String) });
    await Queue.updateOne({ _id: desk.id }, { status: 'active' });
    await call(staff, desk).expect(200);
    const skipped = await finish(staff, second, 'skip').expect(200);
    expect(skipped.body.data.entry).toMatchObject({ status: 'skipped', skippedAt: expect.any(String) });
    expect((await request(app).get(board).expect(200)).body.data.recent).toEqual(['CS002', 'CS001']);
    expect((await call(staff, desk).expect(200)).body.data.entry).toBeNull();
  });

  test('validates roles, tenant boundaries and waiting or terminal transitions', async () => {
    const desk = await queue('VA');
    const first = await ticket(desk, 1);
    const cancelled = await ticket(desk, 2, anotherCustomer, 'cancelled');
    await call(owner, desk).expect(403);
    await call(unassigned, desk).expect(404);
    await call(foreign, desk).expect(404);
    await readQueue(foreign, desk, 'events').expect(404);
    await finish(foreign, first, 'complete').expect(404);
    await finish(unassigned, first, 'skip').expect(404);
    await finish(staff, first, 'complete').expect(409);
    await finish(staff, cancelled, 'skip').expect(409);
    await as(staff, 'post', '/queues/' + desk.id + '/call-next').send({ entry: cancelled.id }).expect(400);
    await as(staff, 'post', '/queues/' + desk.id + '/call-next').set('Origin', 'https://example.org').send({}).expect(403);
    expect(await QueueEvent.countDocuments({ queue: desk.id })).toBe(0);
  });

  test('competing complete and skip requests leave exactly one terminal event', async () => {
    const desk = await queue('TE');
    const first = await ticket(desk, 1);
    await call(staff, desk).expect(200);
    const replies = await Promise.all([finish(staff, first, 'complete'), finish(colleague, first, 'skip')]);
    expect(replies.map(reply => reply.status).sort()).toEqual([200, 409]);
    const final = await QueueEntry.findById(first.id);
    expect(['completed', 'skipped']).toContain(final.status);
    expect(await QueueEvent.countDocuments({ entry: first.id })).toBe(2);
    expect(await QueueEvent.countDocuments({ entry: first.id, action: final.status })).toBe(1);
  });

  test('statistics and paginated history count states and identify the staff actor', async () => {
    const desk = await queue('ST');
    const first = await ticket(desk, 1);
    await ticket(desk, 2, anotherCustomer);
    await call(staff, desk).expect(200);
    const active = await readQueue(owner, desk, 'statistics').expect(200);
    expect(active.body.data).toMatchObject({ counts: { waiting: 1, called: 1 }, currentlyServing: 'ST001', total: 2 });
    await finish(colleague, first, 'complete').expect(200);
    const stats = await readQueue(staff, desk, 'statistics').expect(200);
    expect(stats.body.data).toMatchObject({ counts: { waiting: 1, called: 0, completed: 1, skipped: 0, cancelled: 0 }, currentlyServing: null });
    const audit = await readQueue(owner, desk, 'events?limit=1').expect(200);
    expect(audit.body.data.pagination).toEqual({ page: 1, limit: 1, total: 2 });
    expect(audit.body.data.events[0]).toMatchObject({ entry: first.id, action: 'completed', performedBy: colleague.id });
    await readQueue(unassigned, desk, 'statistics').expect(404);
  });

  test('an event write failure rolls back the ticket transition', async () => {
    const desk = await queue('RB');
    const first = await ticket(desk, 1);
    const eventSave = vi.spyOn(QueueEvent.prototype, 'save').mockRejectedValueOnce(new Error('Test audit write failed'));
    try {
      await call(staff, desk).expect(500);
    } finally {
      eventSave.mockRestore();
    }
    expect((await QueueEntry.findById(first.id)).status).toBe('waiting');
    expect(await QueueEvent.countDocuments({ queue: desk.id })).toBe(0);
    await call(staff, desk).expect(200);
  });
});
