const express = require('express');
const { rateLimit } = require('express-rate-limit');
const { register, login, logout, currentUser } = require('../controllers/auth.controller');
const { requireAuth } = require('../middleware/auth.middleware');
const { accountDetails } = require('../validators/auth.validator');
const { validateRegistration } = require('../middleware/registration.middleware');

function authRoutes(registrationLimit, config) {
  const router = express.Router();
  router.post('/register', registrationLimit, validateRegistration(accountDetails), register);
  const loginLimit = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 10,
    skipSuccessfulRequests: true,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: { success: false, message: 'Too many login attempts. Try again later.' },
  });
  router.post('/login', loginLimit, login(config));
  router.post('/logout', logout(config));
  router.get('/me', requireAuth(config), currentUser);
  return router;
}

module.exports = authRoutes;
