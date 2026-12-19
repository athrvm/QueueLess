const { z } = require('zod');

const schema = z.object({
  JWT_SECRET: z.string().regex(/^[a-f0-9]{64}$/i),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(5000),
  MONGODB_URI: z.string().regex(/^mongodb(\+srv)?:\/\/\S+$/),
  CLIENT_ORIGIN: z.string().refine(value => {
    if (!URL.canParse(value)) return false;
    const url = new URL(value);
    return ['http:', 'https:'].includes(url.protocol) && url.origin === value;
  }),
});

function readEnv(source = process.env) {
  const result = schema.safeParse(source);
  if (!result.success) {
    const fields = result.error.issues.map(issue => issue.path.join('.'));
    throw new Error('Invalid environment variables: ' + fields.join(', '));
  }
  return result.data;
}

module.exports = readEnv;
