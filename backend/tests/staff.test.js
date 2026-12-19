const { randomUUID, randomBytes } = require('node:crypto');
const request = require('supertest');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcrypt');
const createApp = require('../src/app');
const { connectDB, disconnectDB } = require('../src/config/db');
const Organisation = require('../src/models/Organisation');
const User = require('../src/models/User');
const Invitation = require('../src/models/StaffInvitation');
const { hashToken, generateInvitation } = require('../src/utils/invitation');

const key = randomBytes(32);
const origin = 'http://localhost:5173';
const makeApp = () => createApp({ NODE_ENV: 'test', CLIENT_ORIGIN: origin, JWT_SECRET: key.toString('hex') });
const app = makeApp();
const url = '/api/v1/invitations';
const staff = '/api/v1/staff';
const cookie = user => 'queueless_session=' + jwt.sign({}, key, { subject: user.id, expiresIn: 3600 });
const password = 'Only a test password!';
const invite = (owner, email) => request(app).post(url).set('Cookie', cookie(owner)).send({ email });
const validate = token => request(app).post(url + '/validate').send({ token });
const accept = token => request(app).post(url + '/accept').send({ token, name: 'Sam', password });
const revoke = (owner, id) => request(app).patch(url + '/' + id + '/revoke').set('Cookie', cookie(owner)).send({});
const list = (user, path = url) => request(app).get(path).set('Cookie', cookie(user));

describe.runIf(process.env.TEST_REPLICA_PORT)('staff management', () => {
  const dbName = 'queueless_staff_' + randomUUID().replaceAll('-', '');
  let a, b;
  async function tenant(name) {
    const org = new Organisation({ name, slug: name });
    const owner = await User.create({
      name, email: name + '@example.org', passwordHash: 'unused', role: 'admin', organisation: org._id,
    });
    org.owner = owner._id;
    await org.save();
    return owner;
  }
  beforeAll(async () => {
    await connectDB(`mongodb://127.0.0.1:${Number(process.env.TEST_REPLICA_PORT)}/${dbName}`);
    a = await tenant('alpha');
    b = await tenant('beta');
  }, 20000);
  afterAll(async () => {
    try {
      if (User.db.name === dbName) await User.db.dropDatabase();
    } finally {
      await disconnectDB();
    }
  });

  test('4.1 one pending invitation per tenant and normalised email', async () => {
    const create = owner => Invitation.create({
      ...generateInvitation(), organisation: owner.organisation, invitedBy: owner._id, email: ' Index@Example.org ',
    });
    const first = await create(a);
    await expect(create(a)).rejects.toMatchObject({ code: 11000 });
    await create(b);
    await Invitation.updateOne({ _id: first.id }, { status: 'revoked' });
    await create(a);
    expect(await Invitation.countDocuments({ email: 'index@example.org' })).toBe(3);
  });

  test('4.2 returns the secret once and stores only its digest', async () => {
    const reply = await invite(a, ' Private@Example.org ').expect('Cache-Control', 'no-store').expect(201);
    const { token, invitation } = reply.body.data;
    expect(invitation.email).toBe('private@example.org');
    expect(reply.text).not.toContain('tokenHash');
    const raw = await Invitation.collection.findOne({ email: invitation.email });
    expect(raw.tokenHash).toBe(hashToken(token));
    expect(raw).not.toHaveProperty('token');
    expect(raw.organisation.toString()).toBe(a.organisation.toString());
    expect(raw.invitedBy.toString()).toBe(a.id);
    expect((await Invitation.findById(raw._id)).tokenHash).toBeUndefined();
  });

  test('4.2 concurrent requests create one pending invitation', async () => {
    const replies = await Promise.all([invite(a, 'race@example.org'), invite(a, ' RACE@example.org ')]);
    expect(replies.map(r => r.status).sort()).toEqual([201, 409]);
    await invite(a, a.email).expect(409);
  });

  test('4.2 rejects privileged fields and rejects foreign origins', async () => {
    const send = () => request(app).post(url).set('Cookie', cookie(a));
    for (const extra of [{ role: 'admin' }, { organisation: b.organisation }, { expiresAt: new Date() }]) {
      await send().send({ email: 'bad@example.org', ...extra }).expect(400);
    }
    await send().send({ email: 'bad' }).expect(400);
    await send().set('Origin', 'https://other.example').send({ email: 'bad@example.org' }).expect(403);
    await send().type('form').send({ email: 'bad@example.org' }).expect(415);
  });

  test('4.3 validation is repeatable and reveals no account or token data', async () => {
    const { token, invitation } = (await invite(a, 'preview@example.org')).body.data;
    for (let i = 0; i < 2; i++) {
      const reply = await validate(token).expect('Cache-Control', 'no-store').expect(200);
      expect(reply.body.data).toEqual({ organisationName: 'alpha', expiresAt: invitation.expiresAt });
    }
    await validate('bad').expect(400);
    await validate('0'.repeat(64)).expect(410);
  });

  test('4.3 expiry applies even before a replacement is issued', async () => {
    const email = 'expired@example.org';
    const { token, invitation } = (await invite(a, email)).body.data;
    await Invitation.updateOne({ _id: invitation.id }, { expiresAt: new Date(0) });
    await validate(token).expect(410);
    await invite(a, email).expect(201);
    expect((await Invitation.findById(invitation.id)).status).toBe('expired');
  });

  test('4.3 disabled inviter or organisation invalidates preview', async () => {
    const { token } = (await invite(b, 'suspended@example.org')).body.data;
    for (const [model, id] of [[User, b.id], [Organisation, b.organisation]]) {
      await model.updateOne({ _id: id }, { isActive: false });
      try {
        await validate(token).expect(410);
      } finally {
        await model.updateOne({ _id: id }, { isActive: true });
      }
    }
  });

  test('4.4 two acceptances commit only one linked staff account and enable login', async () => {
    const email = 'sam@example.org';
    const { token, invitation } = (await invite(a, email)).body.data;
    const results = await Promise.all([accept(token), accept(token)]);
    expect(results.map(r => r.status).sort()).toEqual([201, 410]);
    const created = results.find(r => r.status === 201);
    expect(created.headers['set-cookie']).toBeUndefined();
    const user = await User.findOne({ email }).select('+passwordHash');
    expect(created.body.data.user).toEqual({
      id: user.id, name: 'Sam', role: 'staff', email, organisation: String(a.organisation),
    });
    expect(await bcrypt.compare(password, user.passwordHash)).toBe(true);
    expect((await Invitation.findById(invitation.id)).status).toBe('accepted');
    await validate(token).expect(410);
    const agent = request.agent(app);
    await agent.post('/api/v1/auth/login').send({ email, password }).expect(200);
    const me = await agent.get('/api/v1/auth/me').expect(200);
    expect(me.body.data.user).toEqual(created.body.data.user);
  }, 20000);

  test('4.4 email collision rolls back the invitation claim and preserves the original account', async () => {
    const email = 'existing@example.org';
    const { token, invitation } = (await invite(a, email)).body.data;
    await User.create({ email, role: 'customer', name: 'Customer', passwordHash: 'unused' });
    await accept(token).expect(409);
    expect((await Invitation.findById(invitation.id)).status).toBe('pending');
    expect((await User.findOne({ email })).role).toBe('customer');
  }, 15000);

  test('4.4 expired tokens cannot be used to create accounts', async () => {
    const email = 'timeout@example.org';
    const { token, invitation } = (await invite(a, email)).body.data;
    await Invitation.updateOne({ _id: invitation.id }, { expiresAt: new Date(0) });
    await accept(token).expect(410);
    expect(await User.exists({ email })).toBeNull();
  });

  test('4.5 revocation blocks redemption and permits a fresh invitation', async () => {
    const email = 'revoked@example.org';
    const { token, invitation } = (await invite(a, email)).body.data;
    const reply = await revoke(a, invitation.id).expect(200);
    expect(reply.body.data.invitation.status).toBe('revoked');
    await revoke(a, invitation.id).expect(409);
    await validate(token).expect(410);
    await accept(token).expect(410);
    const replacement = await invite(a, email).expect(201);
    expect(replacement.body.data.token).not.toBe(token);
    await validate(token).expect(410);
    await validate(replacement.body.data.token).expect(200);
  });

  test('4.5 listing hides secrets and displays expired records without a cleanup job', async () => {
    const { invitation } = (await invite(b, 'old@example.org')).body.data;
    await Invitation.updateOne({ _id: invitation.id }, { expiresAt: new Date(0) });
    const page = await list(b).query({ limit: 1 }).expect(200);
    expect(page.body.data.invitations).toHaveLength(1);
    expect(page.body.data.invitations[0].status).toBe('expired');
    expect(page.text).not.toContain('token');
    await revoke(b, invitation.id).expect(409);
    await revoke(b, 'bad').expect(400);
    await list(b).query({ limit: 51 }).expect(400);
    await list(b, staff).query({ page: 0 }).expect(400);
  });

  test('4.5 accepting and revoking cannot both succeed', async () => {
    const email = 'atomic@example.org';
    const { invitation, token } = (await invite(b, email)).body.data;
    const [accepted, revoked] = await Promise.all([accept(token), revoke(b, invitation.id)]);
    expect([[201, 409], [410, 200]]).toContainEqual([accepted.status, revoked.status]);
    const record = await Invitation.findById(invitation.id);
    expect(record.status).toBe(accepted.status === 201 ? 'accepted' : 'revoked');
    expect(await User.countDocuments({ email })).toBe(accepted.status === 201 ? 1 : 0);
  }, 15000);

  test('4.6 lists and revocation stay inside the signed-in organisation', async () => {
    const email = 'local@example.org';
    const { invitation, token } = (await invite(a, email)).body.data;
    await revoke(b, invitation.id).expect(404);
    await validate(token).expect(200);
    const foreign = await list(b).expect(200);
    expect(foreign.text).not.toContain(email);
    await list(b).query({ organisation: a.organisation.toString() }).expect(400);
    await accept(token).expect(201);
    await revoke(a, invitation.id).expect(409);
    const local = await list(a, staff).expect(200);
    const person = local.body.data.staff.find(item => item.email === email);
    expect(Object.keys(person).sort()).toEqual(['createdAt', 'email', 'id', 'isActive', 'name']);
    expect(local.text).not.toContain(a.email);
    expect((await list(b, staff).expect(200)).text).not.toContain(email);
    await list(b, staff).query({ organisation: a.organisation.toString() }).expect(400);
  }, 15000);

  test('4.6 staff and customers cannot manage invitations or view staff lists', async () => {
    const { token, invitation } = (await invite(a, 'worker@example.org')).body.data;
    const employee = (await accept(token).expect(201)).body.data.user;
    const customer = await User.create({
      name: 'Visitor', email: 'visitor@example.org', passwordHash: 'unused', role: 'customer',
    });
    for (const user of [employee, customer]) {
      await list(user).expect(403);
      await list(user, staff).expect(403);
      await invite(user, 'other@example.org').expect(403);
      await revoke(user, invitation.id).expect(403);
    }
    await request(app).post('/api/v1/organisations').set('Cookie', cookie(employee)).send({
      admin: { name: 'Other', email: 'another@example.org', password },
      organisation: { name: 'Other', slug: 'other' },
    }).expect(403);
    await list(employee, '/api/v1/organisations/me').expect(403);
    await request(app).patch('/api/v1/organisations/' + a.organisation)
      .set('Cookie', cookie(employee)).send({ name: 'Changed' }).expect(403);
  }, 15000);

  test('4.6 a disabled organisation blocks staff login, sessions, owner actions and acceptance', async () => {
    const email = 'disabled@example.org';
    const { token } = (await invite(b, email)).body.data;
    const employee = (await accept(token).expect(201)).body.data.user;
    const pending = (await invite(b, 'later@example.org')).body.data;
    await Organisation.updateOne({ _id: b.organisation }, { isActive: false });
    try {
      await list(employee, '/api/v1/auth/me').expect(401);
      await request(app).post('/api/v1/auth/login').send({ email, password }).expect(401);
      await list(b, staff).expect(404);
      await invite(b, 'denied@example.org').expect(404);
      await accept(pending.token).expect(410);
    } finally {
      await Organisation.updateOne({ _id: b.organisation }, { isActive: true });
    }
  }, 15000);

  test('4.6 an admin with a mismatched owner reference cannot manage the tenant', async () => {
    const mismatch = await User.create({
      name: 'Mismatch', role: 'admin', organisation: a.organisation, email: 'mismatch@example.org', passwordHash: 'unused',
    });
    await list(mismatch).expect(404);
    await invite(mismatch, 'fake@example.org').expect(404);
  });
});

test.each([{ role: 'admin' }, { email: 'substitute@example.org' }, { organisation: 'other' },
  { password: 'short' }, { name: '' }, { token: 'bad' }])('4.4 invalid acceptance %#', async extra => {
  await request(app).post(url + '/accept').send({
    token: 'a'.repeat(64), name: 'Sample', password, ...extra,
  }).expect(400);
});

test('4.6 anonymous users cannot manage invitations or browse staff', async () => {
  await request(app).get(staff).expect(401);
  await request(app).get(url).expect(401);
  await request(app).post(url).send({ email: 'nobody@example.org' }).expect(401);
  await request(app).patch(url + '/123/revoke').send({}).expect(401);
});

test('4.6 public invitation checks have a request limit', async () => {
  const client = request(makeApp());
  for (let i = 0; i < 60; i++) await client.post(url + '/validate').send({}).expect(400);
  await client.post(url + '/validate').send({}).expect(429);
}, 15000);
