const http = require('node:http');
const { once } = require('node:events');
const { randomBytes, randomUUID } = require('node:crypto');
const { setTimeout: delay } = require('node:timers/promises');
const request = require('supertest');
const jwt = require('jsonwebtoken');
const { io: connect } = require('socket.io-client');
const createApp = require('../src/app');
const { connectDB, disconnectDB } = require('../src/config/db');
const { attachRealtime, socketPath } = require('../src/sockets/realtime');
const Organisation = require('../src/models/Organisation');
const Queue = require('../src/models/Queue');
const User = require('../src/models/User');

const key = randomBytes(32);
const origin = 'http://localhost:5173';
const config = { NODE_ENV: 'test', CLIENT_ORIGIN: origin, JWT_SECRET: key.toString('hex') };
const cookie = (user, expiry = 3600) => 'queueless_session=' + jwt.sign({}, key, { subject: user.id, expiresIn: expiry });

async function startServer() {
  const app = createApp(config);
  const server = http.createServer(app);
  const io = attachRealtime(server, app, config);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return { server, io, url: 'http://127.0.0.1:' + server.address().port };
}

function client(url, session, options = {}) {
  return connect(url, {
    path: socketPath, transports: ['websocket'], autoConnect: false, reconnection: false,
    extraHeaders: session ? { Cookie: session } : {}, ...options,
  });
}

function wait(socket, event, predicate = () => true) {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      socket.off(event, listener);
      reject(new Error('Timed out waiting for ' + event));
    }, 3000);
    function listener(value) {
      if (!predicate(value)) return;
      clearTimeout(timeout);
      socket.off(event, listener);
      resolve(value);
    }
    socket.on(event, listener);
  });
}

const subscribe = (socket, queueId) => socket.timeout(3000).emitWithAck('queue:subscribe', { queueId });
const organisation = (socket, organisationId) => socket.timeout(3000).emitWithAck('organisation:subscribe', { organisationId });

test('8.1 Engine.IO shares the HTTP listener', async () => {
  const { server, io } = await startServer();
  try {
    await request(server).get(socketPath + '/?EIO=4&transport=polling').expect(200);
    await request(server).get('/api/v1/missing').expect(404);
  } finally {
    await io.close();
  }
});

test('8.2 rejects unsigned, expired and untrusted-origin connections', async () => {
  const { io, url, server } = await startServer();
  try {
    const user = { id: '507f1f77bcf86cd799439011' };
    for (const [session, options] of [[null, {}], [cookie(user, -1), {}], [cookie(user), {
      extraHeaders: { Cookie: cookie(user), Origin: 'https://example.org' },
    }]]) {
      const socket = client(url, session, options);
      const rejected = wait(socket, 'connect_error');
      socket.connect();
      expect(await rejected).toBeInstanceOf(Error);
      expect(socket.connected).toBe(false);
      socket.close();
    }
    await request(server).get(socketPath + '/?EIO=4&transport=polling')
      .set('Origin', 'https://example.org').expect(403);
  } finally {
    await io.close();
  }
});

describe.runIf(process.env.TEST_REPLICA_PORT)('live Socket.IO with MongoDB', () => {
  const dbName = 'queueless_socket_' + randomUUID().replaceAll('-', '');
  const sockets = new Set();
  let live, org, admin, staff, outsider, first, second;

  async function makeTenant(name) {
    const record = new Organisation({ name, slug: name });
    const owner = await makeUser(name + '-owner', 'admin', record.id);
    record.owner = owner.id;
    await record.save();
    return { record, owner };
  }
  const makeUser = (name, role, organisationId) => User.create({
    name, role, email: name + '@example.org', passwordHash: 'fixture', organisation: organisationId,
  });
  const desk = prefix => Queue.create({ name: prefix, prefix, organisation: org.id, assignedStaff: [staff.id] });
  const httpAs = (user, method, path, loginCookie = cookie(user)) =>
    request(live.server)[method]('/api/v1' + path).set('Cookie', loginCookie);
  const join = (user, queue) => httpAs(user, 'post', '/queues/' + queue.id + '/join').send({}).expect(201);
  const call = queue => httpAs(staff, 'post', '/queues/' + queue.id + '/call-next').send({}).expect(200);

  async function open(user, options) {
    const loginCookie = cookie(user);
    const socket = client(live.url, loginCookie, options);
    sockets.add(socket);
    const ready = wait(socket, 'connect');
    socket.connect();
    await ready;
    return { socket, loginCookie };
  }

  beforeAll(async () => {
    await connectDB(`mongodb://127.0.0.1:${Number(process.env.TEST_REPLICA_PORT)}/${dbName}`);
    live = await startServer();
    ({ record: org, owner: admin } = await makeTenant('alpha'));
    const foreign = await makeTenant('beta');
    staff = await makeUser('staff', 'staff', org.id);
    outsider = await makeUser('outside', 'staff', foreign.record.id);
    first = await makeUser('first', 'customer');
    second = await makeUser('second', 'customer');
  }, 20000);

  afterEach(() => {
    for (const socket of sockets) socket.close();
    sockets.clear();
  });
  afterAll(async () => {
    await live?.io.close();
    try {
      if (Queue.db.name === dbName) await Queue.db.dropDatabase();
    } finally {
      await disconnectDB();
    }
  });

  test('8.3 and 8.4 authorise queue and organisation subscriptions by role', async () => {
    const queue = await desk('AU');
    const { socket: customer } = await open(first);
    const { socket: owner } = await open(admin, { transports: ['polling'] });
    const { socket: foreign } = await open(outsider);
    const { socket: operator } = await open(staff);
    const legacy = await desk('LG');
    await Queue.collection.updateOne({ _id: legacy._id }, { $unset: { assignedStaff: '' } });
    expect(await subscribe(operator, legacy.id)).toEqual({ ok: false, code: 'FORBIDDEN' });
    expect(await subscribe(customer, queue.id)).toEqual({ ok: false, code: 'FORBIDDEN' });
    expect(await organisation(customer, org.id)).toEqual({ ok: false, code: 'FORBIDDEN' });
    expect(await subscribe(foreign, queue.id)).toEqual({ ok: false, code: 'FORBIDDEN' });
    expect(await organisation(foreign, org.id)).toEqual({ ok: false, code: 'FORBIDDEN' });
    expect(await subscribe(owner, 'bad')).toEqual({ ok: false, code: 'INVALID_INPUT' });
    expect(await organisation(owner, org.id)).toEqual({ ok: true, organisationId: org.id });

    const reply = wait(owner, 'subscription:result');
    owner.emit('queue:subscribe', { queueId: queue.id });
    expect(await reply).toEqual({ event: 'queue:subscribe', ok: true, queueId: queue.id });
    await join(first, queue);
    expect(await subscribe(customer, queue.id)).toEqual({ ok: true, queueId: queue.id });
  });

  test('8.5 and 8.6 broadcast after writes and keep positions private across clients', async () => {
    const queue = await desk('LI');
    const { socket: owner } = await open(admin);
    const { socket: operator } = await open(staff);
    const { socket: foreign } = await open(outsider);
    await subscribe(owner, queue.id);
    await organisation(owner, org.id);
    await subscribe(operator, queue.id);
    await organisation(foreign, String(outsider.organisation));
    const ownerUpdates = vi.fn();
    const foreignUpdates = vi.fn();
    owner.on('queue:updated', ownerUpdates);
    foreign.on('queue:updated', foreignUpdates);

    const firstJoinEvent = wait(operator, 'queue:updated', payload => payload.reason === 'joined');
    const a = (await join(first, queue)).body.data.entry;
    expect(await firstJoinEvent).toEqual({
      queueId: queue.id, organisationId: org.id, status: 'active', reason: 'joined',
    });
    const { socket: customerA } = await open(first);
    await subscribe(customerA, queue.id);
    const updateA = wait(customerA, 'customer:position');
    const b = (await join(second, queue)).body.data.entry;
    expect(await updateA).toEqual({
      queueId: queue.id, entryId: a.id, token: 'LI001', status: 'waiting', position: 1, currentlyServing: null,
    });
    const { socket: customerB } = await open(second);
    await subscribe(customerB, queue.id);

    const calledA = wait(customerA, 'customer:position', payload => payload.status === 'called');
    const movedB = wait(customerB, 'customer:position', payload => payload.currentlyServing === 'LI001');
    await call(queue);
    expect(await calledA).toMatchObject({ entryId: a.id, status: 'called', position: null });
    expect(await movedB).toMatchObject({ entryId: b.id, position: 1, status: 'waiting' });

    const completed = wait(customerA, 'customer:position', payload => payload.status === 'completed');
    await httpAs(staff, 'patch', '/entries/' + a.id + '/complete').send({}).expect(200);
    expect(await completed).toMatchObject({ entryId: a.id, position: null, currentlyServing: null });
    expect(await subscribe(customerA, queue.id)).toEqual({ ok: false, code: 'FORBIDDEN' });

    const cancelled = wait(customerB, 'customer:position', payload => payload.status === 'cancelled');
    const ownerCancelled = wait(owner, 'queue:updated', payload => payload.reason === 'cancelled');
    await httpAs(second, 'patch', '/entries/' + b.id + '/cancel').send({}).expect(200);
    expect(await cancelled).toMatchObject({ entryId: b.id, position: null });
    await ownerCancelled;
    expect(ownerUpdates.mock.calls.map(([payload]) => payload.reason)).toEqual([
      'joined', 'joined', 'called', 'completed', 'cancelled',
    ]);
    expect(foreignUpdates).not.toHaveBeenCalled();
  });

  test('8.5 broadcasts pause, resume and skip, and omits rejected transitions', async () => {
    const queue = await desk('EV');
    await join(first, queue);
    const { socket: operator } = await open(staff);
    await subscribe(operator, queue.id);
    const paused = wait(operator, 'queue:updated', payload => payload.reason === 'paused');
    await httpAs(admin, 'patch', '/queues/' + queue.id + '/status').send({ status: 'paused' }).expect(200);
    expect(await paused).toMatchObject({ status: 'paused' });
    const rejectedUpdate = vi.fn();
    operator.on('queue:updated', rejectedUpdate);
    await httpAs(staff, 'post', '/queues/' + queue.id + '/call-next').send({}).expect(409);
    await delay(100);
    expect(rejectedUpdate).not.toHaveBeenCalled();
    const resumed = wait(operator, 'queue:updated', payload => payload.reason === 'resumed');
    await httpAs(admin, 'patch', '/queues/' + queue.id + '/status').send({ status: 'active' }).expect(200);
    expect(await resumed).toMatchObject({ status: 'active' });
    const called = (await call(queue)).body.data.entry;
    const skipped = wait(operator, 'queue:updated', payload => payload.reason === 'skipped');
    await httpAs(staff, 'patch', '/entries/' + called.id + '/skip').send({}).expect(200);
    expect(await skipped).toMatchObject({ queueId: queue.id });
  });

  test('8.7 reconnects, resubscribes and recovers the latest state through REST', async () => {
    const queue = await desk('RE');
    const { socket } = await open(staff, { reconnection: true, reconnectionDelay: 1000, randomizationFactor: 0 });
    await subscribe(socket, queue.id);
    const disconnected = wait(socket, 'disconnect');
    const reconnected = wait(socket, 'connect');
    socket.io.engine.close();
    await disconnected;
    await join(first, queue);
    await reconnected;
    expect(await subscribe(socket, queue.id)).toMatchObject({ ok: true });
    const snapshot = await httpAs(staff, 'get', '/queues/' + queue.id + '/statistics').expect(200);
    expect(snapshot.body.data.counts.waiting).toBe(1);
    const next = wait(socket, 'queue:updated', payload => payload.reason === 'called');
    await call(queue);
    expect(await next).toMatchObject({ queueId: queue.id });
  });

  test('8.8 removes revoked subscriptions and disconnects the logged-out session', async () => {
    const queue = await desk('RV');
    const { socket, loginCookie } = await open(staff);
    await subscribe(socket, queue.id);
    await organisation(socket, org.id);
    const updates = vi.fn();
    socket.on('queue:updated', updates);
    await httpAs(admin, 'patch', '/queues/' + queue.id + '/staff').send({ staffIds: [] }).expect(200);
    expect(await subscribe(socket, queue.id)).toEqual({ ok: false, code: 'FORBIDDEN' });
    await join(first, queue);
    await delay(100);
    expect(updates).not.toHaveBeenCalled();
    const disconnected = wait(socket, 'disconnect');
    await httpAs(staff, 'post', '/auth/logout', loginCookie).send({}).expect(200);
    expect(await disconnected).toBe('io server disconnect');
  });
});
