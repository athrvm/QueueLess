const request = require('supertest');
const createApp = require('../src/app');
const db = require('../src/config/db');
const readEnv = require('../src/config/env');

const origin = 'http://localhost:5173';
const app = createApp({ NODE_ENV: 'test', CLIENT_ORIGIN: origin });
const health = '/api/v1/health';

afterEach(() => vi.restoreAllMocks());

test('healthy database and allowed frontend', async () => {
  vi.spyOn(db, 'pingDB').mockResolvedValue(true);
  await request(app).get(health).set('Origin', origin)
    .expect('Access-Control-Allow-Origin', origin)
    .expect('X-Content-Type-Options', 'nosniff')
    .expect('Cache-Control', 'no-store')
    .expect(200, { success: true, message: 'Service ready', data: { database: 'connected' } });
});

test('disconnected database and an untrusted origin', async () => {
  const response = await request(app).get(health).set('Origin', 'https://example.org').expect(503);
  expect(response.headers['access-control-allow-origin']).toBeUndefined();
  expect(response.body.data.database).toBe('unavailable');
});

test('unknown route', async () => {
  await request(app).get('/missing').expect(404, { success: false, message: 'Route not found' });
});

test('malformed JSON', async () => {
  await request(app).post(health).type('json').send('{').expect(400, {
    success: false, message: 'Bad request',
  });
});

test('oversized JSON', async () => {
  await request(app).post(health).send({ text: 'a'.repeat(102400) }).expect(413);
});

test('async errors reach the handler without exposing details', async () => {
  vi.spyOn(db, 'pingDB').mockRejectedValue(new Error('private details'));
  vi.spyOn(console, 'error').mockImplementation(() => {});
  await request(app).get(health).expect(500, { success: false, message: 'Internal server error' });
});

const env = { JWT_SECRET: 'ab'.repeat(32), MONGODB_URI: 'mongodb://localhost/queueless', CLIENT_ORIGIN: origin };
test('valid environment converts the port to a number', () => {
  expect(readEnv({ ...env, PORT: '5001' }).PORT).toBe(5001);
});

test.each([
  ['JWT_SECRET', undefined], ['JWT_SECRET', 'short'], ['JWT_SECRET', 'z'.repeat(64)],
  ['PORT', '65536'], ['PORT', '0'], ['MONGODB_URI', undefined],
  ['MONGODB_URI', 'private'], ['CLIENT_ORIGIN', '*'], ['CLIENT_ORIGIN', origin + '/path'],
])('rejects invalid %s (%s)', (field, value) => {
  expect(() => readEnv({ ...env, [field]: value })).toThrow('Invalid environment variables: ' + field);
});
