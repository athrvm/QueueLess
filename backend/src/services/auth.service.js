const bcrypt = require('bcrypt');
const User = require('../models/User');
const Organisation = require('../models/Organisation');

async function validMembership(user) {
  if (user.role !== 'staff') return true;
  return Boolean(user.organisation && await Organisation.exists({ _id: user.organisation, isActive: true }));
}

async function registerCustomer({ name, email, password }) {
  const passwordHash = await bcrypt.hash(password, 12);
  try {
    const user = await User.create({ name, email, passwordHash, role: 'customer' });
    return { id: user.id, name: user.name, email: user.email, role: user.role };
  } catch (error) {
    // The unique index also covers simultaneous requests for the same email.
    if (error.code === 11000 && error.keyPattern?.email) return null;
    throw error;
  }
}

// An unknown email still incurs a cost-12 comparison. This hash belongs to no account.
const dummyHash = '$2b$12$DgewVMAuCrQFjKO1sh/mn.BJTDP0AujC2rHfjVsggjXAXaIQmNjSm';

async function authenticate({ email, password }) {
  const user = await User.findOne({ email }).select('+passwordHash');
  const matches = await bcrypt.compare(password, user?.passwordHash ?? dummyHash);
  if (!matches || !user?.isActive || !await validMembership(user)) return null;

  return publicUser(user);
}

async function findActiveUser(id) {
  const user = await User.findOne({ _id: id, isActive: true }).select('name email role organisation');
  return user && await validMembership(user) ? publicUser(user) : null;
}

function publicUser(user) {
  return {
    id: user.id, name: user.name, email: user.email,
    role: user.role, organisation: user.organisation,
  };
}

module.exports = { registerCustomer, authenticate, findActiveUser };
