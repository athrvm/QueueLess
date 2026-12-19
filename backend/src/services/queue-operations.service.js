const mongoose = require('mongoose');
const Queue = require('../models/Queue');
const QueueEntry = require('../models/QueueEntry');
const QueueEvent = require('../models/QueueEvent');
const User = require('../models/User');
const { supportsTransactions } = require('../config/db');
const { present, tokenLabel } = require('./entry.service');

function scope(user) {
  const filter = { organisation: user.organisation };
  if (user.role === 'staff') filter.assignedStaff = user.id;
  return filter;
}

async function pageOf(query, count, { page, limit }) {
  const [rows, total] = await Promise.all([query.skip((page - 1) * limit).limit(limit).lean(), count]);
  return { rows, pagination: { page, limit, total } };
}

async function assignedQueues(user, paging) {
  const filter = scope(user);
  const { rows, pagination } = await pageOf(
    Queue.find(filter).select('name description prefix status').sort({ name: 1, _id: 1 }),
    Queue.countDocuments(filter), paging,
  );
  return { queues: rows.map(({ _id, ...queue }) => ({ id: _id, ...queue })), pagination };
}

async function assignStaff(user, queueId, staffIds) {
  const filter = { ...scope(user), _id: queueId };
  if (!await Queue.exists(filter)) return { outcome: 'missing' };

  const available = await User.countDocuments({
    _id: { $in: staffIds }, organisation: user.organisation, role: 'staff', isActive: true,
  });
  if (available !== staffIds.length) return { outcome: 'invalidStaff' };
  const queue = await Queue.findOneAndUpdate(filter, { $set: { assignedStaff: staffIds } }, { returnDocument: 'after' });
  return queue ? { outcome: 'ok', queue: { id: queue.id, staffIds: queue.assignedStaff } } : { outcome: 'missing' };
}

async function listEntries(queue, { status, ...paging }) {
  const filter = { queue: queue._id, organisation: queue.organisation };
  if (status !== 'all') filter.status = status;
  const { rows, pagination } = await pageOf(
    QueueEntry.find(filter).sort({ tokenNumber: 1 }).populate('customer', 'name'),
    QueueEntry.countDocuments(filter), paging,
  );
  return {
    entries: rows.map(item => ({
      ...present(item),
      customer: item.customer ? { id: item.customer._id, name: item.customer.name } : null,
    })),
    pagination,
  };
}

async function statistics(queue) {
  const filter = { queue: queue._id, organisation: queue.organisation };
  const [groups, called] = await Promise.all([
    QueueEntry.aggregate([{ $match: filter }, { $group: { _id: '$status', count: { $sum: 1 } } }]),
    QueueEntry.findOne({ ...filter, status: 'called' }).select('tokenNumber tokenPrefix').lean(),
  ]);
  const counts = { waiting: 0, called: 0, completed: 0, skipped: 0, cancelled: 0 };
  for (const { _id, count } of groups) counts[_id] = count;
  return {
    queue: queue._id, status: queue.status, counts,
    total: groups.reduce((sum, group) => sum + group.count, 0),
    currentlyServing: called ? tokenLabel(called) : null,
  };
}

async function audit(queue, paging) {
  const filter = { queue: queue._id, organisation: queue.organisation };
  const { rows, pagination } = await pageOf(
    QueueEvent.find(filter).select('-__v').sort({ timestamp: -1, _id: -1 }),
    QueueEvent.countDocuments(filter), paging,
  );
  return { events: rows.map(({ _id, ...event }) => ({ id: _id, ...event })), pagination };
}

async function recordTransition(entry, queue, actor, action, timestamp, session) {
  // Writing the queue serialises staff operations with changes to its status or assignments.
  await Queue.updateOne({ _id: queue._id }, { $inc: { serviceRevision: 1 } }, { session, timestamps: false });
  await new QueueEvent({
    entry: entry._id, queue: queue._id, organisation: queue.organisation,
    performedBy: actor.id, action, timestamp,
  }).save({ session });
  return { outcome: 'ok', entry: present(entry) };
}

async function callNext(user, queueId) {
  if (!await supportsTransactions()) return { outcome: 'unavailable' };

  try {
    return await mongoose.connection.transaction(async session => {
      const queue = await Queue.findOne({ ...scope(user), _id: queueId }).session(session);
      if (!queue) return { outcome: 'missing' };
      if (queue.status !== 'active') return { outcome: 'closed' };
      const filter = { queue: queue._id, organisation: queue.organisation };

      if (await QueueEntry.exists({ ...filter, status: 'called' }).session(session)) return { outcome: 'busy' };
      const timestamp = new Date();
      const entry = await QueueEntry.findOneAndUpdate(
        { ...filter, status: 'waiting' },
        { $set: { status: 'called', calledAt: timestamp } },
        { sort: { tokenNumber: 1 }, returnDocument: 'after', runValidators: true, session },
      );
      if (!entry) return { outcome: 'empty' };

      return recordTransition(entry, queue, user, 'called', timestamp, session);
    });
  } catch (error) {
    if (error.code === 11000 && error.keyPattern?.queue && Object.keys(error.keyPattern).length === 1) return { outcome: 'busy' };
    throw error;
  }
}

async function finish(user, entryId, status) {
  if (!await supportsTransactions()) return { outcome: 'unavailable' };

  return mongoose.connection.transaction(async session => {
    const entry = await QueueEntry.findOne({ _id: entryId, organisation: user.organisation }).session(session);
    if (!entry) return { outcome: 'missing' };
    const queue = await Queue.findOne({ ...scope(user), _id: entry.queue }).session(session);
    if (!queue) return { outcome: 'missing' };
    if (queue.status === 'inactive') return { outcome: 'closed' };
    if (entry.status !== 'called') return { outcome: 'invalidState' };

    const timestamp = new Date();
    entry.status = status;
    entry[status === 'completed' ? 'completedAt' : 'skippedAt'] = timestamp;
    await entry.save({ session });

    return recordTransition(entry, queue, user, status, timestamp, session);
  });
}

module.exports = { scope, assignedQueues, assignStaff, listEntries, statistics, audit, callNext, finish };
