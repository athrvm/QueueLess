const { io } = require('socket.io-client');
const { socketPath } = require('../src/sockets/realtime');

async function main() {
  const base = new URL(process.env.QUEUELESS_URL ?? 'http://localhost:5000').origin;
  const {
    QUEUELESS_EMAIL: email, QUEUELESS_PASSWORD: password, QUEUELESS_QUEUE_ID: queueId,
    QUEUELESS_ORGANISATION_ID: organisationId, QUEUELESS_ENTRY_ID: entryId,
  } = process.env;
  if (!email || !password || (!queueId && !organisationId)) {
    throw new Error('Set QUEUELESS_EMAIL, QUEUELESS_PASSWORD and a queue or organisation ID.');
  }
  const login = await fetch(base + '/api/v1/auth/login', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }),
  });
  if (!login.ok) throw new Error('Login failed with HTTP ' + login.status);
  const cookie = login.headers.getSetCookie().find(value => value.startsWith('queueless_session='))?.split(';')[0];
  if (!cookie) throw new Error('The login response did not include a session cookie.');

  const socket = io(base, { path: socketPath, autoConnect: false, extraHeaders: { Cookie: cookie } });
  const watches = [];
  if (queueId) watches.push(['queue:subscribe', { queueId }]);
  if (organisationId) watches.push(['organisation:subscribe', { organisationId }]);

  socket.on('queue:updated', update => console.log('queue:updated', update));
  socket.on('customer:position', position => console.log('customer:position', position));
  socket.on('disconnect', reason => console.log('Disconnected', reason));
  socket.on('connect_error', error => console.error('Connection error:', error.message));
  socket.on('connect', async () => {
    console.log('Connected');
    for (const [event, payload] of watches) {
      try {
        const result = await socket.timeout(4000).emitWithAck(event, payload);
        console.log(event, result);
      } catch (error) {
        console.error(event, error.message);
      }
    }

    const path = entryId ? '/entries/' + entryId : queueId ? '/queues/' + queueId + '/statistics' : null;
    if (path) {
      try {
        const snapshot = await fetch(base + '/api/v1' + path, { headers: { Cookie: cookie } });
        console.log('REST snapshot', snapshot.status, await snapshot.json());
      } catch (error) {
        console.error('Could not refresh REST state:', error.message);
      }
    }
  });

  socket.connect();
  process.once('SIGINT', () => socket.close());
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
