require('./setup');
const request = require('supertest');
const mongoose = require('mongoose');
const connectDB = require('../src/config/db');
const { connectRedis, getRedisClient } = require('../src/config/redis');
const createApp = require('../src/app');
const Gateway = require('../src/models/Gateway');

let app;

beforeAll(async () => {
  await connectDB();
  await connectRedis(); // requires a real local Redis on 127.0.0.1:6379
  app = createApp();

  // Seed a guaranteed-success gateway so tests are deterministic
  await Gateway.create({ name: 'TestGateway', successRate: 1, averageLatencyMs: 10, priority: 1 });
});

afterAll(async () => {
  const redis = getRedisClient();
  await redis.quit();
});

afterEach(async () => {
  // Keep Gateway seed, wipe everything else between tests
  const collections = mongoose.connection.collections;
  for (const key of Object.keys(collections)) {
    if (key !== 'gateways') await collections[key].deleteMany({});
  }
});

describe('POST /api/v1/payments', () => {
  it('rejects a request with no Idempotency-Key header', async () => {
    const res = await request(app)
      .post('/api/v1/payments')
      .send({ orderId: 'ORD-1', amount: 1000, customerId: 'CUS-1' });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('creates a payment with valid data', async () => {
    const res = await request(app)
      .post('/api/v1/payments')
      .set('Idempotency-Key', 'test-key-1')
      .send({ orderId: 'ORD-1', amount: 1000, customerId: 'CUS-1' });

    expect(res.status).toBe(201);
    expect(res.body.data.status).toBe('CREATED');
    expect(res.body.data.paymentId).toMatch(/^PAY-/);
  });

  it('returns the same payment on idempotent replay', async () => {
    const first = await request(app)
      .post('/api/v1/payments')
      .set('Idempotency-Key', 'test-key-2')
      .send({ orderId: 'ORD-2', amount: 2000, customerId: 'CUS-1' });

    const second = await request(app)
      .post('/api/v1/payments')
      .set('Idempotency-Key', 'test-key-2')
      .send({ orderId: 'ORD-2', amount: 2000, customerId: 'CUS-1' });

    expect(second.headers['x-idempotent-replay']).toBe('true');
    expect(second.body.data.paymentId).toBe(first.body.data.paymentId);
  });

  it('rejects a non-integer amount', async () => {
    const res = await request(app)
      .post('/api/v1/payments')
      .set('Idempotency-Key', 'test-key-3')
      .send({ orderId: 'ORD-3', amount: 10.5, customerId: 'CUS-1' });

    expect(res.status).toBe(400);
  });
});

describe('Payment state machine', () => {
  async function createPayment(key) {
    const res = await request(app)
      .post('/api/v1/payments')
      .set('Idempotency-Key', key)
      .send({ orderId: `ORD-${key}`, amount: 5000, customerId: 'CUS-1' });
    return res.body.data.paymentId;
  }

  it('processes a payment to SUCCESS with a 100%-success gateway', async () => {
    const paymentId = await createPayment('sm-1');
    const res = await request(app).post(`/api/v1/payments/${paymentId}/process`);

    expect(res.status).toBe(200);
    expect(res.body.data.payment.status).toBe('SUCCESS');
    expect(res.body.data.payment.selectedGateway).toBe('TestGateway');
  });

  it('rejects cancelling a payment that is already SUCCESS', async () => {
    const paymentId = await createPayment('sm-2');
    await request(app).post(`/api/v1/payments/${paymentId}/process`);

    const res = await request(app).post(`/api/v1/payments/${paymentId}/cancel`);
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('INVALID_STATE_TRANSITION');
  });

  it('allows cancelling a payment still in CREATED', async () => {
    const paymentId = await createPayment('sm-3');
    const res = await request(app).post(`/api/v1/payments/${paymentId}/cancel`);

    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('CANCELLED');
  });

  it('returns 404 for an unknown paymentId', async () => {
    const res = await request(app).get('/api/v1/payments/PAY-DOESNOTEXIST');
    expect(res.status).toBe(404);
  });
});

describe('Concurrency lock', () => {
  it('rejects a second concurrent /process call on the same payment', async () => {
    const createRes = await request(app)
      .post('/api/v1/payments')
      .set('Idempotency-Key', 'lock-test-1')
      .send({ orderId: 'ORD-LOCK', amount: 3000, customerId: 'CUS-1' });
    const paymentId = createRes.body.data.paymentId;

    const [first, second] = await Promise.all([
      request(app).post(`/api/v1/payments/${paymentId}/process`),
      request(app).post(`/api/v1/payments/${paymentId}/process`),
    ]);

    const statuses = [first.status, second.status].sort();
    expect(statuses).toEqual([200, 423]);
  });
  describe('Users', () => {
  it('creates a user', async () => {
    const res = await request(app)
      .post('/api/v1/users')
      .send({ name: 'Test User', email: 'test-user-1@example.com' });

    expect(res.status).toBe(201);
    expect(res.body.data.userId).toMatch(/^CUS-/);
    expect(res.body.data.email).toBe('test-user-1@example.com');
  });

  it('rejects a user with no email', async () => {
    const res = await request(app)
      .post('/api/v1/users')
      .send({ name: 'No Email' });

    expect(res.status).toBe(400);
  });

  it('fetches a user by userId', async () => {
    const createRes = await request(app)
      .post('/api/v1/users')
      .send({ name: 'Fetch Me', email: 'fetch-me@example.com' });

    const res = await request(app).get(`/api/v1/users/${createRes.body.data.userId}`);
    expect(res.status).toBe(200);
    expect(res.body.data.name).toBe('Fetch Me');
  });

  it('returns 404 for an unknown userId', async () => {
    const res = await request(app).get('/api/v1/users/CUS-DOESNOTEXIST');
    expect(res.status).toBe(404);
  });
});

describe('Webhooks', () => {
  async function createPayment(key) {
    const res = await request(app)
      .post('/api/v1/payments')
      .set('Idempotency-Key', key)
      .send({ orderId: `ORD-${key}`, amount: 4000, customerId: 'CUS-1' });
    return res.body.data.paymentId;
  }

  it('persists a webhook event even when the transition is rejected', async () => {
    const paymentId = await createPayment('wh-1');

    // CREATED -> CANCELLED is not in WEBHOOK_VALID_TRANSITIONS
    const res = await request(app)
      .post('/api/v1/webhooks/TestGateway')
      .send({ paymentId, status: 'CANCELLED' });

    expect(res.status).toBe(200);
    expect(res.body.data.received).toBe(true);
    expect(res.body.data.applied).toBe(false);
    expect(res.body.data.eventId).toBeDefined();
  });

  it('applies a webhook confirming SUCCESS on a still-CREATED payment', async () => {
    const paymentId = await createPayment('wh-2');

    const res = await request(app)
      .post('/api/v1/webhooks/TestGateway')
      .send({ paymentId, status: 'SUCCESS' });

    expect(res.status).toBe(200);
    expect(res.body.data.applied).toBe(true);

    const paymentRes = await request(app).get(`/api/v1/payments/${paymentId}`);
    expect(paymentRes.body.data.status).toBe('SUCCESS');
  });

  it('treats a duplicate webhook confirming the same status as an idempotent no-op', async () => {
    const paymentId = await createPayment('wh-3');

    const first = await request(app)
      .post('/api/v1/webhooks/TestGateway')
      .send({ paymentId, status: 'SUCCESS' });
    expect(first.body.data.applied).toBe(true);

    const second = await request(app)
      .post('/api/v1/webhooks/TestGateway')
      .send({ paymentId, status: 'SUCCESS' });
    expect(second.status).toBe(200);
    // Idempotent no-op still returns 200/received, doesn't error
    expect(second.body.data.received).toBe(true);
  });

  it('rejects a webhook for an unknown payment gracefully (no 500)', async () => {
    const res = await request(app)
      .post('/api/v1/webhooks/TestGateway')
      .send({ paymentId: 'PAY-DOESNOTEXIST', status: 'SUCCESS' });

    expect(res.status).toBe(200);
    expect(res.body.data.applied).toBe(false);
    expect(res.body.data.reason).toBe('Payment not found');
  });

  it('rejects a webhook with missing fields', async () => {
    const res = await request(app)
      .post('/api/v1/webhooks/TestGateway')
      .send({ status: 'SUCCESS' });

    expect(res.status).toBe(400);
  });
});
});