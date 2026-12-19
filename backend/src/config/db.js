const mongoose = require('mongoose');
const User = require('../models/User');
const Organisation = require('../models/Organisation');

async function connectDB(uri) {
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 });
  await Promise.all([User.init(), Organisation.init()]);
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

module.exports = { connectDB, pingDB, disconnectDB: () => mongoose.disconnect() };
