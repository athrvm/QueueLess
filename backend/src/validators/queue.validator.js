const { z } = require('zod');
const { organisationId: queueId, pagination } = require('./organisation.validator');

const createQueue = z.strictObject({
  name: z.string().trim().min(1).max(100),
  description: z.string().trim().max(1000).optional(),
  prefix: z.string().trim().regex(/^[a-zA-Z]{1,5}$/).toUpperCase(),
});
const updateQueue = createQueue.partial().refine(value => Object.keys(value).length > 0);
const queueStatus = z.strictObject({ status: z.enum(['active', 'paused']) });

module.exports = { queueId, pagination, createQueue, updateQueue, queueStatus };
