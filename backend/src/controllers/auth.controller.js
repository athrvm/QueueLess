const cookieParser = require('cookie-parser');
const parseCookies = cookieParser();
const { issueSession, clearSession } = require('../utils/session');
const { loginDetails } = require('../validators/auth.validator');
const { registerCustomer, authenticate } = require('../services/auth.service');

async function register(req, res) {
  const user = await registerCustomer(req.body);
  if (!user) {
    return res.status(409).json({ success: false, message: 'Email already registered' });
  }
  res.status(201).json({ success: true, message: 'Customer registered', data: { user } });
}

function login(config) {
  return async (req, res) => {
    res.set('Cache-Control', 'no-store');
    // Browsers send Origin on cross-origin POSTs. Only accept JSON from API clients.
    const origin = req.get('Origin');
    if (origin !== undefined && origin !== config.CLIENT_ORIGIN) {
      return res.status(403).json({ success: false, message: 'Origin not allowed' });
    }
    if (!req.is('application/json')) {
      return res.status(415).json({ success: false, message: 'Expected application/json' });
    }
    const input = loginDetails.safeParse(req.body);
    if (!input.success) {
      return res.status(400).json({ success: false, message: 'Invalid login details' });
    }

    const user = await authenticate(input.data);
    if (!user) {
      return res.status(401).json({ success: false, message: 'Invalid email or password' });
    }

    issueSession(res, user.id, config);
    res.status(200).json({ success: true, message: 'Login successful', data: { user } });
  };
}

function logout(config) {
  return (req, res) => {
    res.set('Cache-Control', 'no-store');
    const origin = req.get('Origin');
    // A cross-site form cannot supply application/json. Reject explicit foreign origins even for JSON.
    if (origin === undefined ? !req.is('application/json') : origin !== config.CLIENT_ORIGIN) {
      return res.status(403).json({ success: false, message: 'Logout request not allowed' });
    }

    // Allow stale cookies to be removed without requiring a valid session.
    parseCookies(req, res, () => res.app.locals.realtime?.disconnectSession(req.cookies));
    clearSession(res, config);
    res.status(200).json({ success: true, message: 'Logout successful' });
  };
}

function currentUser(req, res) {
  res.status(200).json({ success: true, message: 'Current user retrieved', data: { user: req.user } });
}

module.exports = { register, login, logout, currentUser };
