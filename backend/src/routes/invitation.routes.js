const express = require('express');
const { rateLimit } = require('express-rate-limit');
const { requireAuth } = require('../middleware/auth.middleware');
const { requireRole, ownerScope } = require('../middleware/role.middleware');
const { activeOwner } = require('../services/invitation.service');
const schemas = require('../validators/invitation.validator');
const controller = require('../controllers/invitation.controller');

async function verifyOwner(req, res, next) {
  if (!await activeOwner(req.ownerFilter)) {
    return res.status(404).json({ success: false, message: 'Organisation not found' });
  }
  next();
}

function invitationRoutes(config) {
  const router = express.Router();
  const owner = [requireAuth(config), requireRole('admin'), ownerScope, verifyOwner];
  const limit = rateLimit({
    windowMs: 15 * 60 * 1000, limit: 60, standardHeaders: 'draft-7', legacyHeaders: false,
    message: { success: false, message: 'Too many invitation requests. Try again later.' },
  });

  function jsonBody(schema) {
    return (req, res, next) => {
      res.set('Cache-Control', 'no-store');
      const origin = req.get('Origin');
      if (origin !== undefined && origin !== config.CLIENT_ORIGIN) {
        return res.status(403).json({ success: false, message: 'Origin not allowed' });
      }
      if (!req.is('application/json')) {
        return res.status(415).json({ success: false, message: 'Expected application/json' });
      }
      const input = schema.safeParse(req.body);
      if (!input.success) return res.status(400).json({ success: false, message: 'Invalid invitation details' });
      req.body = input.data;
      next();
    };
  }

  router.post('/invitations', owner, limit, jsonBody(schemas.create), controller.create);
  router.post('/invitations/validate', limit, jsonBody(schemas.validate), controller.validate);
  router.post('/invitations/accept', limit, jsonBody(schemas.accept), controller.accept);
  router.get('/invitations', owner, controller.invitations);
  router.patch('/invitations/:id/revoke', owner, jsonBody(schemas.revoke), controller.revoke);
  router.get('/staff', owner, controller.staff);
  return router;
}

module.exports = invitationRoutes;
