const mongoose = require('mongoose');
const Organisation = require('../models/Organisation');
const Queue = require('../models/Queue');
const QueueEntry = require('../models/QueueEntry');
const { supportsTransactions } = require('../config/db');

const tokenLabel = entry => entry.tokenPrefix + String(entry.tokenNumber).padStart(3, '0');

function present(entry) {
  const { _id, queue, organisation, tokenNumber, status, joinedAt, calledAt, completedAt, skippedAt, cancelledAt } = entry;
  return {
    id: _id, queue, organisation, tokenNumber, token: tokenLabel(entry), status,
    joinedAt, calledAt, completedAt, skippedAt, cancelledAt,
  };
}

async function discover({ organisation, page, limit }) {
  const filter = { status: 'active' };
  if (organisation) filter.organisation = new mongoose.Types.ObjectId(organisation);

  const [result] = await Queue.aggregate([
    { $match: filter },
    { $sort: { name: 1, _id: 1 } },
    { $lookup: {
      from: Organisation.collection.name, localField: 'organisation', foreignField: '_id',
      pipeline: [{ $match: { isActive: true } }, { $project: { name: 1, slug: 1 } }],
      as: 'organisation',
    } },
    { $unwind: '$organisation' },
    { $facet: {
      queues: [
        { $skip: (page - 1) * limit }, { $limit: limit },
        { $project: { _id: 0, id: '$_id', name: 1, description: 1, prefix: 1, status: 1,
          organisation: { id: '$organisation._id', name: '$organisation.name', slug: '$organisation.slug' } } },
      ],
      count: [{ $count: 'total' }],
    } },
  ]);
  return { queues: result.queues, pagination: { page, limit, total: result.count[0]?.total ?? 0 } };
}

async function join(queueId, customer) {
  if (!await supportsTransactions()) return { outcome: 'unavailable' };

  try {
    return await mongoose.connection.transaction(async session => {
      const queue = await Queue.findOne({ _id: queueId, status: { $in: ['active', 'paused'] } })
        .select('organisation status').session(session);
      if (!queue || !await Organisation.exists({ _id: queue.organisation, isActive: true }).session(session)) {
        return { outcome: 'missing' };
      }
      if (queue.status === 'paused') return { outcome: 'paused' };

      // Reserve the previous counter value and save the entry in the same transaction.
      const reserved = await Queue.findOneAndUpdate(
        { _id: queueId, status: 'active', nextTokenNumber: { $lt: Number.MAX_SAFE_INTEGER } },
        { $inc: { nextTokenNumber: 1 } }, { session, returnDocument: 'before' },
      );
      if (!reserved) return { outcome: 'unavailable' };

      const entry = new QueueEntry({
        queue: reserved.id, organisation: reserved.organisation, customer,
        tokenNumber: reserved.nextTokenNumber, tokenPrefix: reserved.prefix,
      });
      await entry.save({ session });
      return { outcome: 'created', entry: present(entry) };
    });
  } catch (error) {
    if (error.code === 11000 && error.keyPattern?.customer) return { outcome: 'duplicate' };
    throw error;
  }
}

async function detail(filter) {
  const entry = await QueueEntry.findOne(filter).lean();
  if (!entry) return null;

  const [ahead, called] = await Promise.all([
    entry.status === 'waiting' ? QueueEntry.countDocuments({
      queue: entry.queue, status: 'waiting', tokenNumber: { $lt: entry.tokenNumber },
    }) : null,
    QueueEntry.findOne({ queue: entry.queue, status: 'called' }).sort({ tokenNumber: 1 })
      .select('tokenPrefix tokenNumber').lean(),
  ]);
  return {
    ...present(entry),
    position: ahead === null ? null : ahead + 1,
    currentlyServing: called ? tokenLabel(called) : null,
  };
}

async function history(customer, { page, limit }) {
  const filter = { customer };
  const [entries, total] = await Promise.all([
    QueueEntry.find(filter).sort({ joinedAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    QueueEntry.countDocuments(filter),
  ]);
  return { entries: entries.map(present), pagination: { page, limit, total } };
}

async function cancel(filter) {
  const entry = await QueueEntry.findOneAndUpdate(
    { ...filter, status: 'waiting' }, { $set: { status: 'cancelled', cancelledAt: new Date() } },
    { returnDocument: 'after', runValidators: true },
  );
  if (entry) return { outcome: 'cancelled', entry: present(entry) };
  return { outcome: await QueueEntry.exists(filter) ? 'invalidState' : 'missing' };
}

// Public screens only receive ticket labels. Keep staff and customer IDs private.
async function display(id) {
  const queue = await Queue.findOne({ _id: id, status: { $in: ['active', 'paused'] } }).lean();
  if (!queue) return null;
  const org = await Organisation.findOne({ _id: queue.organisation, isActive: true }).select('name').lean();
  if (!org) return null;
  const [snapshot] = await QueueEntry.aggregate([
    { $match: { queue: queue._id, organisation: org._id } },
    { $facet: {
      waiting: [{ $match: { status: 'waiting' } }, { $count: 'total' }],
      called: [{ $match: { status: 'called' } }, { $limit: 1 }],
      recent: [
        { $match: { status: { $in: ['completed', 'skipped'] }, calledAt: { $ne: null } } },
        { $sort: { calledAt: -1, tokenNumber: -1 } }, { $limit: 5 },
      ],
    } },
  ]);
  return {
    name: queue.name, organisation: org.name, status: queue.status,
    waiting: snapshot.waiting[0]?.total ?? 0,
    currentlyServing: snapshot.called.length ? tokenLabel(snapshot.called[0]) : null,
    recent: snapshot.recent.map(tokenLabel),
  };
}

module.exports = { display, discover, join, detail, history, cancel, present, tokenLabel };
