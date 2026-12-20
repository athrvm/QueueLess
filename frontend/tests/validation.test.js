import test from 'node:test';
import assert from 'node:assert/strict';
import { validate } from '../src/validation.js';
const account = {
  name: ' Ana ',
  email: 'ANA@example.org',
  password: '  twelve spaces ',
};
test('normalises identities without changing passwords', () => {
  assert.deepEqual(validate('register', account).data, {
    ...account,
    email: 'ana@example.org',
    name: 'Ana',
  });
});
test('sign-in accepts legacy passwords while registration counts Unicode and bytes', () => {
  assert.ok(validate('login', { ...account, password: 'short' }).data);
  for (const password of ['short', ' '.repeat(12), '🙂'.repeat(19)])
    assert.ok(validate('register', { ...account, password }).errors.password);
  assert.ok(
    validate('register', { ...account, password: '🙂'.repeat(18) }).data,
  );
});
test('organisation slugs, email addresses and invitation codes', () => {
  assert.ok(
    validate('organisation', { ...account, orgName: 'Clinic', slug: 'a--b' })
      .errors.slug,
  );
  assert.ok(validate('invite', { email: 'bad' }).errors.email);
  assert.ok(
    validate('accept', { ...account, token: 'A'.repeat(64) }).errors.token,
  );
});
test('queue length and prefix rules', () => {
  assert.equal(
    validate('queue', { name: 'GP', prefix: 'gp', description: '' }).data
      .prefix,
    'GP',
  );
  assert.equal(
    Object.keys(
      validate('queue', {
        name: ' ',
        prefix: '1234',
        description: 'a'.repeat(1001),
      }).errors,
    ).length,
    3,
  );
});
