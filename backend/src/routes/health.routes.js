const router = require('express').Router();
const db = require('../config/db');

router.get('/health', async (req, res) => {
  const ready = await db.pingDB();
  res.set('Cache-Control', 'no-store').status(ready ? 200 : 503).json({
    success: ready,
    message: ready ? 'Service ready' : 'Service unavailable',
    data: { database: ready ? 'connected' : 'unavailable' },
  });
});

module.exports = router;
