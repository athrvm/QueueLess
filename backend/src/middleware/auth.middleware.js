const cookieParser = require('cookie-parser');
const { sessionUserId } = require('../utils/session');
const { findActiveUser } = require('../services/auth.service');

function requireAuth(config) {
  // Keep cookie parsing local to protected routes. Express accepts a middleware array.
  return [cookieParser(), async function verifySession(req, res, next) {
    res.set('Cache-Control', 'no-store');
    const id = sessionUserId(req.cookies, config);
    const user = id ? await findActiveUser(id) : null;
    if (!user) {
      return res.status(401).json({ success: false, message: 'Authentication required' });
    }
    req.user = user;
    next();
  }];
}

// Organisation sign-up is public, but a signed-in staff member cannot initiate it.
function blockStaffRegistration(config) {
  return [cookieParser(), async (req, res, next) => {
    const id = sessionUserId(req.cookies, config);
    if (id && (await findActiveUser(id))?.role === 'staff') {
      return res.status(403).json({ success: false, message: 'Access denied' });
    }
    next();
  }];
}

module.exports = { requireAuth, blockStaffRegistration };
