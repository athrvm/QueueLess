import { z } from 'zod';
const name = z.string().trim().min(1, 'Enter a name').max(100);
const email = z
  .string()
  .trim()
  .toLowerCase()
  .max(254)
  .pipe(z.email('Enter a valid email address'));
const password = z
  .string()
  .min(1, 'Enter your password')
  .refine(
    (v) => new TextEncoder().encode(v).length <= 72,
    'Use at most 72 UTF-8 bytes',
  );
const strong = password.refine(
  (v) => v.trim() && [...v].length >= 12,
  'Use at least 12 characters, including a non-space character',
);
const slug = z
  .string()
  .trim()
  .toLowerCase()
  .max(80)
  .regex(
    /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
    'Use letters, numbers and single hyphens between words',
  );
const description = z.string().trim().max(1000);
export const schemas = {
  login: { email, password },
  register: { name, email, password: strong },
  organisation: { orgName: name, slug, name, email, password: strong },
  accept: {
    token: z
      .string()
      .trim()
      .regex(/^[a-f0-9]{64}$/, 'Enter the 64-character invitation code'),
    name,
    password: strong,
  },
  profile: { name, slug, address: z.string().trim().max(300), description },
  queue: {
    name,
    prefix: z
      .string()
      .trim()
      .regex(/^[a-zA-Z]{1,5}$/, 'Use 1 to 5 letters from A to Z')
      .toUpperCase(),
    description,
  },
  invite: { email },
};
export function validate(type, values) {
  const result = z.object(schemas[type]).safeParse(values);
  return result.success
    ? { data: result.data }
    : { errors: z.flattenError(result.error).fieldErrors };
}
