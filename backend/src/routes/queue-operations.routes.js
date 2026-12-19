const express = require('express');
const { z } = require('zod');
const Queue = require('../models/Queue');
const Organisation = require('../models/Organisation');
const { requireAuth } = require('../middleware/auth.middleware');
const { requireRole, ownerScope } = require('../middleware/role.middleware');
const { organisationId: objectId, pagination } = require('../validators/organisation.validator');
const service = require('../services/queue-operations.service');

const assignment = z.strictObject({
  staffIds: z.array(objectId).max(100).refine(ids => new Set(ids).size === ids.length),
});
const entryQuery = pagination.extend({
  status: z.enum(['waiting', 'called', 'completed', 'skipped', 'cancelled', 'all']).default('waiting'),
});
const empty = z.strictObject({});
const failures = {
  missing: [404, 'Queue or entry not found'],
  busy: [409, 'A ticket is already being served'],
  closed: [409, 'Queue status does not permit this operation'],
  invalidState: [409, 'Only called tickets can be completed or skipped'],
  invalidStaff: [400, 'Assignments require active staff in this organisation'],
  unavailable: [503, 'Queue operations require transaction support'],
};

function fail(res, status, message) {
  res.status(status).json({ success: false, message });
}

function success(res, message, data) {
  res.json({ success: true, message, data });
}

function queueOperationsRoutes(config) {
  const router = express.Router();
  const auth = requireAuth(config);
  const staff = [auth, requireRole('staff')];
  const activeOwner = async (req, res, next) => {
    if (!await Organisation.exists(req.ownerFilter)) return fail(res, 404, 'Organisation not found');
    next();
  };
  const owner = [auth, requireRole('admin'), ownerScope, activeOwner];
  const reader = [auth, requireRole('staff', 'admin'), (req, res, next) => {
    if (req.user.role === 'staff') return next();
    ownerScope(req, res, () => activeOwner(req, res, next));
  }];

  function parseId(req, res, next) {
    const id = objectId.safeParse(req.params.id);
    if (!id.success) return fail(res, 400, 'Invalid ID');
    req.resourceId = id.data;
    next();
  }

  function body(schema) {
    return (req, res, next) => {
      const origin = req.get('Origin');
      if (origin !== undefined && origin !== config.CLIENT_ORIGIN) return fail(res, 403, 'Origin not allowed');
      if (!req.is('application/json')) return fail(res, 415, 'Expected application/json');
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return fail(res, 400, 'Invalid queue operation details');
      req.body = parsed.data;
      next();
    };
  }

  function readQueue(schema, read, message) {
    return async (req, res) => {
      const query = schema.safeParse(req.query);
      if (!query.success) return fail(res, 400, 'Invalid filters');
      const queue = await Queue.findOne({ ...service.scope(req.user), _id: req.resourceId }).lean();
      if (!queue) return fail(res, ...failures.missing);
      success(res, message, await read(queue, query.data));
    };
  }

  function transition(status, message) {
    return async (req, res) => {
      const result = await service.finish(req.user, req.resourceId, status);
      if (result.outcome !== 'ok') return fail(res, ...failures[result.outcome]);
      res.app.locals.realtime?.queueChanged(result.entry.queue, status, result.entry.id);
      success(res, message, { entry: result.entry });
    };
  }

  router.get('/queues/assigned', staff, async (req, res) => {
    const query = pagination.safeParse(req.query);
    if (!query.success) return fail(res, 400, 'Invalid pagination');
    success(res, 'Assigned queues retrieved', await service.assignedQueues(req.user, query.data));
  });

  router.patch('/queues/:id/staff', owner, parseId, body(assignment), async (req, res) => {
    const result = await service.assignStaff(req.user, req.resourceId, req.body.staffIds);
    if (result.outcome !== 'ok') return fail(res, ...failures[result.outcome]);
    res.app.locals.realtime?.queueChanged(result.queue.id, 'assignments_changed');
    success(res, 'Staff assignments updated', { queue: result.queue });
  });

  router.get('/queues/:id/entries', staff, parseId, readQueue(entryQuery, service.listEntries, 'Queue entries retrieved'));
  router.get('/queues/:id/statistics', reader, parseId, readQueue(z.strictObject({}), service.statistics, 'Queue statistics retrieved'));
  router.get('/queues/:id/events', reader, parseId, readQueue(pagination, service.audit, 'Queue events retrieved'));

  router.post('/queues/:id/call-next', staff, parseId, body(empty), async (req, res) => {
    const result = await service.callNext(req.user, req.resourceId);
    if (result.outcome === 'empty') return success(res, 'No waiting tickets', { entry: null });
    if (result.outcome !== 'ok') return fail(res, ...failures[result.outcome]);
    res.app.locals.realtime?.queueChanged(result.entry.queue, 'called', result.entry.id);
    success(res, 'Next ticket called', { entry: result.entry });
  });

  router.patch('/entries/:id/complete', staff, parseId, body(empty), transition('completed', 'Ticket completed'));
  router.patch('/entries/:id/skip', staff, parseId, body(empty), transition('skipped', 'Ticket skipped'));

  return router;
}

module.exports = queueOperationsRoutes;
