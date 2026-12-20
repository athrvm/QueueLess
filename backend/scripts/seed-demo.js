// Usage: node --env-file-if-exists=.env scripts/seed-demo.js --confirm-reset queueless
const { randomBytes } = require('node:crypto');
const mongoose = require('mongoose');
const bcrypt = require('bcrypt');
const User = require('../src/models/User');
const Organisation = require('../src/models/Organisation');
const Queue = require('../src/models/Queue');
const QueueEntry = require('../src/models/QueueEntry');
const QueueEvent = require('../src/models/QueueEvent');
const StaffInvitation = require('../src/models/StaffInvitation');

const organisations = [
  { name: 'Riverside Family Clinic', slug: 'riverside-family-clinic', address: '18 Willow Road, Bristol', queues: [
    ['General Practice', 'GP'], ['Blood Tests', 'BT'], ['Vaccinations', 'VX'], ['Prescription Collection', 'RX'], ['Physiotherapy', 'PT'],
  ] },
  { name: 'Northgate Community Hub', slug: 'northgate-community-hub', address: '4 Market Lane, Leeds', queues: [
    ['Housing Advice', 'HA'], ['Benefits Support', 'BS'], ['Document Check', 'DC'], ['Digital Help', 'DH'], ['Appointments', 'AP'],
  ] },
  { name: 'Harbour Dental Practice', slug: 'harbour-dental-practice', address: '26 Quay Street, Cardiff', queues: [
    ['Dental Check-ups', 'DE'], ['Hygienist', 'HY'], ['Urgent Care', 'UC'], ['Treatment Planning', 'TP'],
  ] },
];
const customerNames = [
  'Aisha Khan', 'Oliver Reed', 'Priya Shah', 'George Evans', 'Maya Patel', 'Noah Clarke',
  'Amelia Hughes', 'Leo Morgan', 'Zara Ali', 'Arthur Price', 'Isla Bennett', 'Jacob Singh',
  'Sophie Davies', 'Ethan Murphy', 'Lily Ahmed', 'Henry Brooks', 'Nina Mehta', 'Oscar Lewis',
  'Ella Wood', 'Daniel Thomas', 'Ruby Foster', 'Samir Hussain', 'Grace Turner', 'Adam Wilson',
  'Freya Morris', 'Ben Collins', 'Hana Rahman', 'Theo James', 'Mila White', 'Isaac Brown',
];
const staffNames = ['Ellie', 'Owen', 'Hannah', 'Ravi', 'Megan', 'Lewis', 'Fatima', 'Aaron', 'Chloe', 'Imran', 'Beth', 'Nikhil', 'Sarah', 'Dylan'];

async function main() {
  const expected = process.argv[2] === '--confirm-reset' ? process.argv[3] : undefined;
  if (!expected || process.argv.length !== 4 || !/^[a-zA-Z0-9_-]+$/.test(expected)) {
    throw new Error('Usage: node --env-file-if-exists=.env scripts/seed-demo.js --confirm-reset <database-name>');
  }
  if (process.env.NODE_ENV === 'production') throw new Error('Refusing to reset a production database');
  if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI is required');

  await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 5000, autoIndex: false });
  const actual = mongoose.connection.db.databaseName;
  if (actual !== expected || ['admin', 'config', 'local', 'test'].includes(actual)) {
    throw new Error(`Connected to ${actual}. Pass that exact development database name to --confirm-reset.`);
  }
  const hello = await mongoose.connection.db.command({ hello: 1 });
  if (!hello.setName && hello.msg !== 'isdbgrid') throw new Error('A replica set is required for the application workflows');

  // This deletes only the selected application database, including its indexes.
  await mongoose.connection.dropDatabase();
  for (const model of [User, Organisation, Queue, QueueEntry, QueueEvent, StaffInvitation]) {
    await model.createCollection();
    await model.createIndexes();
  }

  const password = `QueueLess-${randomBytes(12).toString('base64url')}`;
  const passwordHash = await bcrypt.hash(password, 12);
  const customers = await User.insertMany(customerNames.map((name, i) => ({
    name, email: `customer${String(i + 1).padStart(2, '0')}@example.test`, passwordHash, role: 'customer',
  })));

  let staffIndex = 0;
  const accounts = [];
  const now = Date.now();
  for (const [orgIndex, fixture] of organisations.entries()) {
    const orgId = new mongoose.Types.ObjectId();
    const admin = await User.create({
      name: `${fixture.name} Admin`, email: `admin${orgIndex + 1}@example.test`, passwordHash,
      role: 'admin', organisation: orgId,
    });
    await Organisation.create({ _id: orgId, name: fixture.name, slug: fixture.slug,
      address: fixture.address, owner: admin._id, description: 'Appointments and walk-in services.' });
    accounts.push({ organisation: fixture.name, email: admin.email, role: 'admin' });

    for (const [queueIndex, [name, prefix]] of fixture.queues.entries()) {
      const member = await User.create({
        name: staffNames[staffIndex], email: `staff${String(staffIndex + 1).padStart(2, '0')}@example.test`,
        passwordHash, role: 'staff', organisation: orgId,
      });
      accounts.push({ organisation: fixture.name, email: member.email, role: `staff · ${name}` });
      staffIndex++;
      const queue = await Queue.create({ name, prefix, organisation: orgId, assignedStaff: [member._id],
        status: orgIndex === 2 && queueIndex === 3 ? 'paused' : 'active', nextTokenNumber: 8,
        description: `Join the ${name.toLowerCase()} queue at ${fixture.name}.` });
      const entries = [];
      for (let number = 1; number <= 7; number++) {
        const joinedAt = new Date(now - (9 - number) * 6 * 60_000);
        const base = { queue: queue._id, organisation: orgId, customer: customers[(staffIndex * 3 + number) % customers.length]._id,
          tokenNumber: number, tokenPrefix: prefix, joinedAt };
        if (number === 1 || number === 2) {
          const calledAt = new Date(joinedAt.getTime() + 5 * 60_000);
          entries.push({ ...base, status: 'completed', calledAt, completedAt: new Date(calledAt.getTime() + 4 * 60_000) });
        } else if (number === 3) {
          entries.push({ ...base, status: 'called', calledAt: new Date(joinedAt.getTime() + 5 * 60_000) });
        } else {
          entries.push({ ...base, status: 'waiting' });
        }
      }
      const saved = await QueueEntry.insertMany(entries);
      const events = saved.slice(0, 3).flatMap((entry, i) => {
        const called = { queue: queue._id, entry: entry._id, organisation: orgId,
          performedBy: member._id, action: 'called', timestamp: entry.calledAt };
        return i < 2 ? [called, { ...called, action: 'completed', timestamp: entry.completedAt }] : [called];
      });
      await QueueEvent.insertMany(events);
    }
  }
  console.log('Reset complete. Created 3 organisations, 3 admins, 14 staff, 14 queues, 30 customers and 98 tickets.');
  console.log('All demo accounts use this password:', password);
  console.log('Admin and staff logins:', accounts);
  console.log('Customer logins: customer01@example.test through customer30@example.test');
}

main().catch(error => { console.error(error.message); process.exitCode = 1; })
  .finally(() => mongoose.disconnect());
