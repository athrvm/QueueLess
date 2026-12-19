const { Server } = require('socket.io');
const cookieParser = require('cookie-parser');
const { z } = require('zod');
const Queue = require('../models/Queue');
const QueueEntry = require('../models/QueueEntry');
const Organisation = require('../models/Organisation');
const { findActiveUser } = require('../services/auth.service');
const { detail } = require('../services/entry.service');
const { organisationId: objectId } = require('../validators/organisation.validator');
const { cookieName, sessionClaims, sessionSeconds } = require('../utils/session');

const socketPath = '/api/v1/socket.io';
const maxQueueRooms = 20;
const queueRoom = id => 'queue:' + id;
const organisationRoom = id => 'organisation:' + id;
const queueInput = z.strictObject({ queueId: objectId });
const organisationInput = z.strictObject({ organisationId: objectId });

async function authenticate(socket, config) {
  const claims = sessionClaims(socket.request.cookies ?? {}, config);
  if (!claims) return null;
  const user = await findActiveUser(claims.sub);
  if (!user) return null;
  return { user, expiresAt: Math.min(claims.exp, claims.iat + sessionSeconds) * 1000 };
}

function canReadStaffQueue(queue, user, organisation) {
  if (!organisation || String(queue.organisation) !== String(user.organisation)) return false;
  if (user.role === 'admin') return String(organisation.owner) === user.id;
  return user.role === 'staff' && Boolean(queue.assignedStaff?.some(id => String(id) === user.id));
}

function attachRealtime(server, app, config) {
  const io = new Server(server, {
    path: socketPath,
    cors: { origin: config.CLIENT_ORIGIN, credentials: true },
    allowRequest: (req, done) => {
      const { origin } = req.headers;
      done(null, origin === undefined || origin === config.CLIENT_ORIGIN);
    },
    maxHttpBufferSize: 16 * 1024,
  });
  const pending = new Map();
  io.engine.use(cookieParser());
  io.use(async (socket, next) => {
    try {
      const session = await authenticate(socket, config);
      if (!session) return next(new Error('Authentication required'));
      socket.data.expiresAt = session.expiresAt;
      next();
    } catch {
      next(new Error('Connection unavailable'));
    }
  });

  io.on('connection', socket => {
    const timer = setTimeout(() => socket.disconnect(true), Math.max(0, socket.data.expiresAt - Date.now()));
    timer.unref();
    socket.once('disconnect', () => clearTimeout(timer));

    function subscribe(event, schema, action) {
      socket.on(event, async (input, ack) => {
        const reply = typeof ack === 'function' ? ack : result => socket.emit('subscription:result', { event, ...result });
        const parsed = schema.safeParse(input);
        if (!parsed.success) return reply({ ok: false, code: 'INVALID_INPUT' });
        try {
          const session = await authenticate(socket, config);
          if (!session) {
            reply({ ok: false, code: 'UNAUTHENTICATED' });
            socket.disconnect(true);
            return;
          }
          const result = await action(session.user, parsed.data);
          if (socket.connected) reply(result);
        } catch {
          reply({ ok: false, code: 'UNAVAILABLE' });
        }
      });
    }

    subscribe('queue:subscribe', queueInput, async (user, { queueId }) => {
      const queue = await Queue.findById(queueId).select('organisation assignedStaff').lean();
      if (!queue) return { ok: false, code: 'FORBIDDEN' };
      const organisation = await Organisation.findOne({ _id: queue.organisation, isActive: true }).select('owner').lean();
      const allowed = user.role === 'customer'
        ? organisation && await QueueEntry.exists({ queue: queueId, customer: user.id, status: { $in: ['waiting', 'called'] } })
        : canReadStaffQueue(queue, user, organisation);
      if (!allowed) return { ok: false, code: 'FORBIDDEN' };
      const room = queueRoom(queueId);
      if (!socket.rooms.has(room) && [...socket.rooms].filter(name => name.startsWith('queue:')).length >= maxQueueRooms) {
        return { ok: false, code: 'ROOM_LIMIT' };
      }
      if (socket.connected) await socket.join(room);
      return { ok: true, queueId };
    });

    subscribe('organisation:subscribe', organisationInput, async (user, { organisationId }) => {
      if (!['admin', 'staff'].includes(user.role) || String(user.organisation) !== organisationId) {
        return { ok: false, code: 'FORBIDDEN' };
      }
      const filter = { _id: organisationId, isActive: true };
      if (user.role === 'admin') filter.owner = user.id;
      if (!await Organisation.exists(filter)) return { ok: false, code: 'FORBIDDEN' };
      if (socket.connected) await socket.join(organisationRoom(organisationId));
      return { ok: true, organisationId };
    });

    for (const [event, schema, room, field] of [
      ['queue:unsubscribe', queueInput, queueRoom, 'queueId'],
      ['organisation:unsubscribe', organisationInput, organisationRoom, 'organisationId'],
    ]) {
      socket.on(event, async (input, ack) => {
        const parsed = schema.safeParse(input);
        const reply = typeof ack === 'function' ? ack : result => socket.emit('subscription:result', { event, ...result });
        if (!parsed.success) return reply({ ok: false, code: 'INVALID_INPUT' });
        await socket.leave(room(parsed.data[field]));
        reply({ ok: true });
      });
    }
  });

  async function deliver(queueId, reason, changedEntryId) {
    const queue = await Queue.findById(queueId).select('organisation status assignedStaff').lean();
    if (!queue) return;
    const room = queueRoom(queueId);
    const sockets = await io.in(room).in(organisationRoom(queue.organisation)).fetchSockets();
    if (!sockets.length) return;
    const organisation = await Organisation.findOne({ _id: queue.organisation, isActive: true }).select('owner').lean();
    const update = { queueId, organisationId: String(queue.organisation), status: queue.status, reason };
    await Promise.all(sockets.map(async socket => {
      const session = await authenticate(socket, config);
      if (!session) return socket.disconnect(true);
      const { user } = session;
      if (user.role !== 'customer') {
        if (canReadStaffQueue(queue, user, organisation)) socket.emit('queue:updated', update);
        else if (socket.rooms.has(room)) await socket.leave(room);
        return;
      }

      if (!socket.rooms.has(room)) return;
      const filter = { queue: queueId, customer: user.id };
      const active = organisation && await QueueEntry.findOne({ ...filter, status: { $in: ['waiting', 'called'] } }).select('_id').lean();
      // A departing customer can receive their own final update before losing room access.
      const id = active?._id ?? changedEntryId;
      const entry = organisation && id ? await detail({ ...filter, _id: id }) : null;
      if (entry && socket.rooms.has(room)) {
        socket.emit('queue:updated', update);
        socket.emit('customer:position', {
          queueId, entryId: String(entry.id), token: entry.token, status: entry.status,
          position: entry.position, currentlyServing: entry.currentlyServing,
        });
      }
      if (!active) await socket.leave(room);
    }));
  }

  app.locals.realtime = {
    queueChanged(id, reason, changedEntryId) {
      const queueId = String(id);
      const task = (pending.get(queueId) ?? Promise.resolve())
        .then(() => deliver(queueId, reason, changedEntryId))
        .catch(error => console.error('Realtime delivery failed:', error.name));
      pending.set(queueId, task);
      void task.then(() => {
        if (pending.get(queueId) === task) pending.delete(queueId);
      });
    },
    disconnectSession(cookies) {
      const token = cookies?.[cookieName];
      if (!token) return;
      for (const socket of io.sockets.sockets.values()) {
        if (socket.request.cookies?.[cookieName] === token) socket.disconnect(true);
      }
    },
  };

  return io;
}

module.exports = { attachRealtime, socketPath };
