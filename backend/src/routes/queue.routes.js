const express = require('express');
const Organisation = require('../models/Organisation');
const { requireAuth } = require('../middleware/auth.middleware');
const { requireRole, ownerScope } = require('../middleware/role.middleware');
const controller = require('../controllers/queue.controller');
const { createQueue, updateQueue, queueStatus } = require('../validators/queue.validator');

function queueRoutes(config) {
  const router = express.Router();
  router.use(requireAuth(config), requireRole('admin'), ownerScope, async (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (!await Organisation.exists(req.ownerFilter)) {
      return res.status(404).json({ success: false, message: 'Organisation not found' });
    }
    next();
  });

  function validateBody(schema) {
    return (req, res, next) => {
      const origin = req.get('Origin');
      if (origin !== undefined && origin !== config.CLIENT_ORIGIN) {
        return res.status(403).json({ success: false, message: 'Origin not allowed' });
      }
      if (!req.is('application/json')) {
        return res.status(415).json({ success: false, message: 'Expected application/json' });
      }
      const body = schema.safeParse(req.body);
      if (!body.success) return res.status(400).json({ success: false, message: 'Invalid queue details' });
      req.body = body.data;
      next();
    };
  }

  router.post('/', validateBody(createQueue), controller.create);
  router.get('/', controller.list);
  router.get('/:id', controller.scopeQueue, controller.get);
  router.patch('/:id', controller.scopeQueue, validateBody(updateQueue), controller.update);
  router.patch('/:id/status', controller.scopeQueue, validateBody(queueStatus), controller.updateStatus);
  return router;
}

module.exports = queueRoutes;
