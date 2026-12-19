const express = require('express');
const { requireAuth, blockStaffRegistration } = require('../middleware/auth.middleware');
const { requireRole, ownerScope } = require('../middleware/role.middleware');
const { register, getMine, update, getPublic, listPublic } = require('../controllers/organisation.controller');
const { organisationRegistration } = require('../validators/organisation.validator');
const { validateRegistration } = require('../middleware/registration.middleware');

function organisationRoutes(registrationLimit, config) {
  const router = express.Router();
  router.post('/', registrationLimit, blockStaffRegistration(config), validateRegistration(organisationRegistration), register);
  const ownerOnly = [requireAuth(config), requireRole('admin'), ownerScope];
  router.get('/me', ownerOnly, getMine);
  router.get('/', listPublic);
  router.get('/:id', getPublic);
  router.patch('/:id', ownerOnly, (req, res, next) => {
    const origin = req.get('Origin');
    if (origin !== undefined && origin !== config.CLIENT_ORIGIN) {
      return res.status(403).json({ success: false, message: 'Origin not allowed' });
    }
    if (!req.is('application/json')) {
      return res.status(415).json({ success: false, message: 'Expected application/json' });
    }
    next();
  }, update);
  return router;
}

module.exports = organisationRoutes;
