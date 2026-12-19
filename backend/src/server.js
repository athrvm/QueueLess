const http = require('node:http');
const { once } = require('node:events');
const readEnv = require('./config/env');
const { connectDB, disconnectDB } = require('./config/db');
const createApp = require('./app');
const { attachRealtime } = require('./sockets/realtime');

async function start() {
  const config = readEnv();
  await connectDB(config.MONGODB_URI);
  console.log('MongoDB connected');

  const app = createApp(config);
  const server = http.createServer(app);
  const io = attachRealtime(server, app, config);
  server.listen(config.PORT);
  await once(server, 'listening');
  console.log('QueueLess listening on port', config.PORT);

  let stopping = false;
  function shutdown() {
    if (stopping) return;
    stopping = true;
    io.close(() => disconnectDB().catch(() => {
      console.error('Database shutdown failed');
      process.exitCode = 1;
    }));
  }
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}

start().catch(async error => {
  // Driver errors can include connection details.
  const reason = error.message.startsWith('Invalid environment variables:')
    ? error.message : error.code || error.name;
  console.error('Startup failed:', reason);
  process.exitCode = 1;
  await disconnectDB();
});
