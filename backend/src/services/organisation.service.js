const bcrypt = require('bcrypt');
const mongoose = require('mongoose');
const User = require('../models/User');
const Organisation = require('../models/Organisation');

async function registerOrganisation({ admin, organisation }) {
  // Standalone servers cannot commit a multi-document transaction.
  const topology = await mongoose.connection.db.command({ hello: 1 });
  if (!topology.setName && topology.msg !== 'isdbgrid') return { unavailable: true };

  // Hash once, outside the transaction, so retries do not repeat the expensive work.
  const passwordHash = await bcrypt.hash(admin.password, 12);
  try {
    return await mongoose.connection.transaction(async session => {
      const user = new User({
        name: admin.name, email: admin.email, passwordHash, role: 'admin',
      });
      const org = new Organisation({ ...organisation, owner: user._id });
      user.organisation = org._id;

      await user.save({ session });
      await org.save({ session });

      return {
        user: { id: user.id, name: user.name, email: user.email, role: user.role, organisation: org.id },
        organisation: { id: org.id, name: org.name, slug: org.slug, owner: user.id },
      };
    });
  } catch (error) {
    if (error.code === 11000 && error.keyPattern?.email) return { conflict: 'email' };
    if (error.code === 11000 && error.keyPattern?.slug) return { conflict: 'slug' };
    throw error;
  }
}

function privateDetails(org) {
  return {
    id: org.id, name: org.name, slug: org.slug, description: org.description, address: org.address,
    owner: org.owner, isActive: org.isActive, createdAt: org.createdAt, updatedAt: org.updatedAt,
  };
}

async function getOwnedOrganisation(filter) {
  const org = await Organisation.findOne(filter);
  return org && privateDetails(org);
}

async function updateOwnedOrganisation(filter, changes) {
  try {
    const org = await Organisation.findOneAndUpdate(filter, { $set: changes }, {
      returnDocument: 'after', runValidators: true,
    });
    return org && privateDetails(org);
  } catch (error) {
    if (error.code === 11000 && error.keyPattern?.slug) return { conflict: 'slug' };
    throw error;
  }
}

const publicFields = 'name slug description address';

function publicDetails(org) {
  return { id: org.id, name: org.name, slug: org.slug, address: org.address, description: org.description };
}

async function getPublicOrganisation(id) {
  const org = await Organisation.findOne({ _id: id, isActive: true }).select(publicFields);
  return org && publicDetails(org);
}

async function listPublicOrganisations({ q, page, limit }) {
  const filter = { isActive: true };
  if (q) {
    // Treat user input as literal text, including punctuation.
    const literal = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    filter.$or = [{ name: literal }, { slug: literal }];
  }
  const [records, total] = await Promise.all([
    Organisation.find(filter).select(publicFields).sort({ name: 1, _id: 1 })
      .skip((page - 1) * limit).limit(limit),
    Organisation.countDocuments(filter),
  ]);
  return { organisations: records.map(publicDetails), pagination: { page, limit, total } };
}

module.exports = {
  registerOrganisation, getOwnedOrganisation, updateOwnedOrganisation,
  getPublicOrganisation, listPublicOrganisations,
};
