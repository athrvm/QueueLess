const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const morgan = require('morgan');
const healthRoutes = require('./routes/health.routes');
const authRoutes = require('./routes/auth.routes');
const organisationRoutes = require('./routes/organisation.routes');
const invitationRoutes = require('./routes/invitation.routes');
const queueRoutes = require('./routes/queue.routes');
const entryRoutes = require('./routes/entry.routes');
const queueOperationsRoutes = require('./routes/queue-operations.routes');
const { createRegistrationLimit } = require('./middleware/registration.middleware');
const { notFound, errorHandler } = require('./middleware/error.middleware');

function createApp(config) {
  const app = express();
  app.use(helmet());
  if (config.NODE_ENV !== 'test') {
    // Keep query strings and invitation tokens out of access logs.
    app.use(morgan(':method :status :response-time ms'));
  }
  app.use(cors({ origin: [config.CLIENT_ORIGIN], credentials: true }));
  app.use(express.json({ limit: '100kb' }));
  app.use('/api/v1', healthRoutes);
  const registrationLimit = createRegistrationLimit();
  app.use('/api/v1/auth', authRoutes(registrationLimit, config));
  app.use('/api/v1/organisations', organisationRoutes(registrationLimit, config));
  app.use('/api/v1', invitationRoutes(config));
  app.use('/api/v1', entryRoutes(config));
  app.use('/api/v1', queueOperationsRoutes(config));
  app.use('/api/v1/queues', queueRoutes(config));
  app.use(notFound);
  app.use(errorHandler);
  return app;
}

module.exports = createApp;
