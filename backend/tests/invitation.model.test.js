const { Types } = require('mongoose');
const { generateInvitation, hashToken } = require('../src/utils/invitation');
const StaffInvitation = require('../src/models/StaffInvitation');

test('tokens have independent random values and a 24-hour lifetime', () => {
  const start = Date.now();
  const first = generateInvitation();
  expect(first.token).toMatch(/^[a-f0-9]{64}$/);
  expect(first.token).not.toBe(generateInvitation().token);
  expect(first.tokenHash).toBe(hashToken(first.token));
  expect(first.tokenHash).not.toBe(first.token);
  expect(first.expiresAt.getTime() - start).toBeGreaterThanOrEqual(86400000);
  expect(first.expiresAt.getTime() - Date.now()).toBeLessThanOrEqual(86400000);
});

test('invitations require references and discard plaintext tokens', async () => {
  const invitation = new StaffInvitation({
    ...generateInvitation(), email: ' Jo@Example.org ', organisation: new Types.ObjectId(),
  });
  await expect(invitation.validate()).rejects.toThrow(/invitedBy/);
  invitation.invitedBy = new Types.ObjectId();
  await invitation.validate();
  expect(invitation.email).toBe('jo@example.org');
  expect(invitation.status).toBe('pending');
  expect(invitation.toObject()).not.toHaveProperty('token');
  invitation.status = 'admin';
  await expect(invitation.validate()).rejects.toThrow(/status/);
});
