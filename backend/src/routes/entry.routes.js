const express = require('express');
const { z } = require('zod');
const { requireAuth } = require('../middleware/auth.middleware');
const { requireRole } = require('../middleware/role.middleware');
const { organisationId: objectId, pagination } = require('../validators/organisation.validator');
const entries = require('../services/entry.service');

const publicQuery = pagination.extend({ organisation: objectId.optional() });
const emptyBody = z.strictObject({});
const joinFailures = {
  missing: [404, 'Queue not found'],
  paused: [409, 'Queue is paused'],
  duplicate: [409, 'You already have an active entry in this queue'],
  unavailable: [503, 'Queue join unavailable'],
};

function fail(res, status, message) {
  return res.status(status).json({ success: false, message });
}

function success(res, status, message, data) {
  res.status(status).json({ success: true, message, data });
}

function entryRoutes(config) {
  const router = express.Router();
  const customer = [requireAuth(config), requireRole('customer')];

  function validateWrite(req, res, next) {
    const origin = req.get('Origin');
    if (origin !== undefined && origin !== config.CLIENT_ORIGIN) return fail(res, 403, 'Origin not allowed');
    if (!req.is('application/json')) return fail(res, 415, 'Expected application/json');
    if (!emptyBody.safeParse(req.body).success) return fail(res, 400, 'Expected an empty JSON object');
    next();
  }

  function parseId(req, res, next) {
    const id = objectId.safeParse(req.params.id);
    if (!id.success) return fail(res, 400, 'Invalid ID');
    req.resourceId = id.data;
    next();
  }

  router.get('/queues/public', async (req, res) => {
    const query = publicQuery.safeParse(req.query);
    if (!query.success) return fail(res, 400, 'Invalid queue filters');
    success(res, 200, 'Public queues retrieved', await entries.discover(query.data));
  });

  router.get('/queues/:id/display', parseId, async (req, res) => {
    const display = await entries.display(req.resourceId);
    if (!display) return fail(res, 404, 'Queue not found');
    res.set('Cache-Control', 'no-store');
    success(res, 200, 'Queue display retrieved', display);
  });

  router.post('/queues/:id/join', customer, parseId, validateWrite, async (req, res) => {
    const result = await entries.join(req.resourceId, req.user.id);
    if (result.outcome !== 'created') return fail(res, ...joinFailures[result.outcome]);
    res.app.locals.realtime?.queueChanged(result.entry.queue, 'joined', result.entry.id);
    success(res, 201, 'Queue joined', { entry: result.entry });
  });

  router.get('/entries/my', customer, async (req, res) => {
    const query = pagination.safeParse(req.query);
    if (!query.success) return fail(res, 400, 'Invalid pagination');
    success(res, 200, 'Queue history retrieved', await entries.history(req.user.id, query.data));
  });

  router.get('/entries/:id', customer, parseId, async (req, res) => {
    const entry = await entries.detail({ _id: req.resourceId, customer: req.user.id });
    if (!entry) return fail(res, 404, 'Entry not found');
    success(res, 200, 'Queue entry retrieved', { entry });
  });

  router.patch('/entries/:id/cancel', customer, parseId, validateWrite, async (req, res) => {
    const result = await entries.cancel({ _id: req.resourceId, customer: req.user.id });
    if (result.outcome === 'missing') return fail(res, 404, 'Entry not found');
    if (result.outcome === 'invalidState') return fail(res, 409, 'Only waiting entries can be cancelled');
    res.app.locals.realtime?.queueChanged(result.entry.queue, 'cancelled', result.entry.id);
    success(res, 200, 'Queue entry cancelled', { entry: result.entry });
  });

  return router;
}

module.exports = entryRoutes;
