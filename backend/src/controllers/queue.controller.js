const Queue = require('../models/Queue');
const { queueId, pagination } = require('../validators/queue.validator');

function serialise(queue) {
  const { _id, organisation, name, description, prefix, status, nextTokenNumber, createdAt, updatedAt } = queue;
  return { id: _id, organisation, name, description, prefix, status, nextTokenNumber, createdAt, updatedAt,
    staffIds: queue.assignedStaff ?? [] };
}

function respond(res, status, message, queue) {
  if (!queue) return res.status(404).json({ success: false, message: 'Queue not found' });
  res.status(status).json({ success: true, message, data: { queue: serialise(queue) } });
}

function prefixConflict(res, error) {
  if (error.code !== 11000 || !error.keyPattern?.prefix) throw error;
  res.status(409).json({ success: false, message: 'Queue prefix already in use' });
}

async function create(req, res) {
  try {
    const queue = await Queue.create({ ...req.body, organisation: req.user.organisation });
    res.app.locals.realtime?.queueChanged(queue.id, 'created');
    respond(res, 201, 'Queue created', queue);
  } catch (error) {
    prefixConflict(res, error);
  }
}

async function list(req, res) {
  const query = pagination.safeParse(req.query);
  if (!query.success) return res.status(400).json({ success: false, message: 'Invalid pagination' });
  const { page, limit } = query.data;
  const filter = { organisation: req.user.organisation };
  const [rows, total] = await Promise.all([
    Queue.find(filter).sort({ createdAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    Queue.countDocuments(filter),
  ]);
  res.json({
    success: true, message: 'Queues retrieved',
    data: { queues: rows.map(serialise), pagination: { page, limit, total } },
  });
}

function scopeQueue(req, res, next) {
  const id = queueId.safeParse(req.params.id);
  if (!id.success) return res.status(400).json({ success: false, message: 'Invalid queue ID' });
  req.queueFilter = { _id: id.data, organisation: req.user.organisation };
  next();
}

async function get(req, res) {
  respond(res, 200, 'Queue retrieved', await Queue.findOne(req.queueFilter).lean());
}

async function update(req, res) {
  try {
    const queue = await Queue.findOneAndUpdate(req.queueFilter, { $set: req.body }, { returnDocument: 'after', runValidators: true });
    if (queue) res.app.locals.realtime?.queueChanged(queue.id, 'updated');
    respond(res, 200, 'Queue updated', queue);
  } catch (error) {
    prefixConflict(res, error);
  }
}

async function updateStatus(req, res) {
  const { status } = req.body;
  const queue = await Queue.findOneAndUpdate(
    { ...req.queueFilter, status: { $in: ['active', 'paused'] } }, { $set: { status } },
    { returnDocument: 'after', runValidators: true },
  );
  if (!queue && await Queue.exists(req.queueFilter)) {
    return res.status(409).json({ success: false, message: 'Inactive queues cannot be paused or resumed' });
  }
  if (queue) res.app.locals.realtime?.queueChanged(queue.id, status === 'paused' ? 'paused' : 'resumed');
  respond(res, 200, 'Queue status updated', queue);
}

module.exports = { create, list, scopeQueue, get, update, updateStatus };
