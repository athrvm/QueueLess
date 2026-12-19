const { z } = require('zod');

const accountDetails = z.strictObject({
  name: z.string().trim().min(1).max(100),
  email: z.string().trim().toLowerCase().max(254).pipe(z.email()),
  // Preserve spaces and reject input that bcrypt would silently truncate.
  password: z.string()
    .refine(value => Array.from(value).length >= 12, 'Use at least 12 characters')
    .refine(value => Buffer.byteLength(value) <= 72, 'Use at most 72 UTF-8 bytes')
    .refine(value => value.trim().length > 0, 'Password cannot be blank'),
});

const loginDetails = z.strictObject({
  email: accountDetails.shape.email,
  // Do not couple existing users to future registration minimums.
  password: z.string().min(1).refine(value => Buffer.byteLength(value) <= 72),
});

module.exports = { accountDetails, loginDetails };
