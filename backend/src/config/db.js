const mongoose = require('mongoose');
const User = require('../models/User');
const Organisation = require('../models/Organisation');
const StaffInvitation = require('../models/StaffInvitation');
const Queue = require('../models/Queue');
const QueueEntry = require('../models/QueueEntry');
const QueueEvent = require('../models/QueueEvent');

async function connectDB(uri) {
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 });
  await Promise.all([User.init(), Organisation.init(), StaffInvitation.init(), Queue.init(), QueueEntry.init(), QueueEvent.init()]);
}

async function pingDB() {
  if (mongoose.connection.readyState !== 1) return false;
  try {
    await mongoose.connection.db.command({ ping: 1 }, { timeoutMS: 2000 });
    return true;
  } catch {
    return false;
  }
}

async function supportsTransactions() {
  const topology = await mongoose.connection.db.command({ hello: 1 });
  return Boolean(topology.setName || topology.msg === 'isdbgrid');
}

module.exports = { connectDB, pingDB, supportsTransactions, disconnectDB: () => mongoose.disconnect() };
