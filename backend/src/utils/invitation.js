const { randomBytes, createHash } = require('node:crypto');

function hashToken(token) {
  return createHash('sha256').update(token).digest('hex');
}

function generateInvitation() {
  const token = randomBytes(32).toString('hex');
  return { token, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000) };
}

module.exports = { generateInvitation, hashToken };
