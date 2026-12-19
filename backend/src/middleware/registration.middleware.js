const { rateLimit } = require('express-rate-limit');

function createRegistrationLimit() {
  return rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 10,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: { success: false, message: 'Too many registration attempts. Try again later.' },
  });
}

function validateRegistration(schema) {
  return (req, res, next) => {
    const input = schema.safeParse(req.body);
    if (!input.success) {
      const errors = input.error.issues.map(issue => ({
        field: issue.path.join('.') || 'body',
        message: issue.code === 'unrecognized_keys' ? 'Unexpected fields' : issue.message,
      }));
      return res.status(400).json({ success: false, message: 'Invalid registration details', errors });
    }
    req.body = input.data;
    next();
  };
}

module.exports = { createRegistrationLimit, validateRegistration };
