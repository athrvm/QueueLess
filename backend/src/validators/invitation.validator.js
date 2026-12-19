const { z } = require('zod');
const { accountDetails } = require('./auth.validator');
const { pagination } = require('./organisation.validator');

const create = accountDetails.pick({ email: true });

const validate = z.strictObject({ token: z.string().regex(/^[a-f0-9]{64}$/) });

const accept = validate.extend(accountDetails.pick({ name: true, password: true }).shape);

const revoke = z.strictObject({});
const invitationId = z.string().regex(/^[a-f0-9]{24}$/i);

module.exports = { create, validate, accept, pagination, revoke, invitationId };
