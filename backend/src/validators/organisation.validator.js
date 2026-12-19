const { z } = require('zod');
const { accountDetails } = require('./auth.validator');

const organisationId = z.string().regex(/^[a-f0-9]{24}$/i).toLowerCase();
const details = z.strictObject({
  name: z.string().trim().min(1).max(100),
  slug: z.string().trim().toLowerCase().max(80)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Use letters a-z, digits and single hyphens between words'),
  description: z.string().trim().max(1000).optional(),
  address: z.string().trim().max(300).optional(),
});

const organisationRegistration = z.strictObject({ admin: accountDetails, organisation: details });
const organisationUpdate = details.partial().refine(value => Object.keys(value).length > 0);

const positiveInt = max => z.string().regex(/^[1-9]\d*$/).transform(Number).pipe(z.number().int().max(max));
const pagination = z.strictObject({
  page: positiveInt(10000).default(1),
  limit: positiveInt(50).default(20),
});
const discoveryQuery = pagination.extend({ q: z.string().trim().max(100).default('') });

module.exports = { organisationRegistration, organisationId, organisationUpdate, discoveryQuery, pagination };
