const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { randomUUID } = require('node:crypto');
const mongoose = require('mongoose');
const bcrypt = require('bcrypt');
const execute = promisify(execFile);

test.runIf(process.env.TEST_REPLICA_PORT)('demo reset replaces accounts and restores queue relationships and indexes', async () => {
  const database = 'ql_seed_' + randomUUID().replaceAll('-', '');
  const uri = 'mongodb://127.0.0.1:' + Number(process.env.TEST_REPLICA_PORT) + '/' + database;
  const client = new mongoose.mongo.MongoClient(uri);
  const db = client.db(database);
  const run = name => execute(process.execPath, ['scripts/seed-demo.js', '--confirm-reset', name], {
    env: { ...process.env, NODE_ENV: 'test', MONGODB_URI: uri },
  });
  try {
    await db.collection('sentinel').insertOne({ preserved: true });
    await expect(run('different')).rejects.toMatchObject({ code: 1 });
    expect(await db.collection('sentinel').countDocuments()).toBe(1);
    await run(database);
    const { stdout } = await run(database);
    const password = stdout.match(/password: (\S+)/)[1];
    expect(await db.collection('sentinel').countDocuments()).toBe(0);
    expect(await db.collection('users').countDocuments()).toBe(47);
    expect(await db.collection('organisations').countDocuments()).toBe(3);
    expect(await db.collection('queueevents').countDocuments()).toBe(70);
    const admin = await db.collection('users').findOne({ email: 'admin1@example.test' });
    expect(await bcrypt.compare(password, admin.passwordHash)).toBe(true);
    const queues = await db.collection('queues').find().toArray();
    expect(queues).toHaveLength(14);
    for (const queue of queues) {
      expect(await db.collection('users').countDocuments({
        _id: queue.assignedStaff[0], role: 'staff', organisation: queue.organisation,
      })).toBe(1);
      const tickets = await db.collection('queueentries').find({ queue: queue._id }).toArray();
      expect(tickets).toHaveLength(7);
      expect(tickets.filter(e => e.status === 'waiting')).toHaveLength(4);
      expect(queue.nextTokenNumber).toBe(8);
    }
    expect((await db.collection('queueentries').indexes()).some(i =>
      i.unique && i.partialFilterExpression?.status === 'called')).toBe(true);
  } finally {
    await db.dropDatabase();
    await client.close();
  }
}, 60000);
