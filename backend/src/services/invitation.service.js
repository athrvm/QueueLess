const mongoose = require('mongoose');
const bcrypt = require('bcrypt');
const { supportsTransactions } = require('../config/db');
const Invitation = require('../models/StaffInvitation');
const Organisation = require('../models/Organisation');
const User = require('../models/User');
const { generateInvitation, hashToken } = require('../utils/invitation');

async function activeOwner(filter) {
  return Organisation.exists(filter);
}

function invitationDetails(record) {
  const { id, email, status, expiresAt, createdAt } = record;
  const expired = status === 'pending' && expiresAt <= new Date();
  return { id, email, status: expired ? 'expired' : status, expiresAt, createdAt };
}

async function createInvitation(owner, email) {
  if (await User.exists({ email })) return null;
  const organisation = owner.organisation;
  // Release the pending index entry on expiry, retaining the original record for history.
  await Invitation.updateOne(
    { organisation, email, status: 'pending', expiresAt: { $lte: new Date() } },
    { $set: { status: 'expired' } },
  );
  const { token, tokenHash, expiresAt } = generateInvitation();
  try {
    const record = await Invitation.create({ organisation, invitedBy: owner.id, email, tokenHash, expiresAt });
    return { invitation: invitationDetails(record), token };
  } catch (error) {
    if (error.code === 11000 && error.keyPattern?.email) return null;
    throw error;
  }
}

async function validInvitation(tokenHash, session = null) {
  const record = await Invitation.findOne({
    tokenHash, status: 'pending', expiresAt: { $gt: new Date() },
  }).session(session);
  if (!record) return null;
  const { organisation, invitedBy } = record;
  const org = await Organisation.findOne({
    _id: organisation, owner: invitedBy, isActive: true,
  }).select('name').session(session);
  if (!org || !await User.exists({
    _id: invitedBy, organisation, role: 'admin', isActive: true,
  }).session(session)) return null;
  return { record, organisationName: org.name };
}

async function validateInvitation(token) {
  const result = await validInvitation(hashToken(token));
  if (!result || await User.exists({ email: result.record.email })) return null;
  return { organisationName: result.organisationName, expiresAt: result.record.expiresAt };
}

async function acceptInvitation({ token, name, password }) {
  const tokenHash = hashToken(token);
  // Reject bad tokens cheaply, then recheck authority and expiry after hashing.
  if (!await validInvitation(tokenHash)) return null;
  if (!await supportsTransactions()) return { unavailable: true };
  const passwordHash = await bcrypt.hash(password, 12);
  try {
    return await mongoose.connection.transaction(async session => {
      const invitation = await validInvitation(tokenHash, session);
      if (!invitation) return null;
      const { record } = invitation;
      const claim = await Invitation.updateOne({
        _id: record._id, status: 'pending', expiresAt: { $gt: new Date() },
      }, { $set: { status: 'accepted' } }, { session });
      if (claim.modifiedCount !== 1) return null;

      const user = new User({
        name, email: record.email, passwordHash, role: 'staff', organisation: record.organisation,
      });
      await user.save({ session });
      return { id: user.id, name, email: user.email, role: user.role, organisation: user.organisation };
    });
  } catch (error) {
    if (error.code === 11000 && error.keyPattern?.email) return { conflict: true };
    throw error;
  }
}

async function revokeInvitation(organisation, id) {
  const updated = await Invitation.findOneAndUpdate(
    { _id: id, organisation, status: 'pending', expiresAt: { $gt: new Date() } },
    { $set: { status: 'revoked' } }, { returnDocument: 'after' },
  );
  if (updated) return invitationDetails(updated);
  if (await Invitation.exists({ _id: id, organisation })) return { conflict: true };
  return null;
}

async function listRecords(model, filter, fields, { page, limit }) {
  const [records, total] = await Promise.all([
    model.find(filter).select(fields).sort({ createdAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit),
    model.countDocuments(filter),
  ]);
  return { records, pagination: { page, limit, total } };
}

async function listInvitations(organisation, query) {
  const { records, pagination } = await listRecords(
    Invitation, { organisation }, 'email status expiresAt createdAt', query,
  );
  return { invitations: records.map(invitationDetails), pagination };
}

async function listStaff(organisation, query) {
  const { records, pagination } = await listRecords(
    User, { organisation, role: 'staff' }, 'name email isActive createdAt', query,
  );
  const staff = records.map(({ id, name, email, isActive, createdAt }) => ({ id, name, email, isActive, createdAt }));
  return { staff, pagination };
}

module.exports = {
  activeOwner, createInvitation, validateInvitation, acceptInvitation,
  revokeInvitation, listInvitations, listStaff,
};
