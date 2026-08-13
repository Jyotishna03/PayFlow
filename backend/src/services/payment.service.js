const { v4: uuidv4 } = require('uuid');
const Payment = require('../models/Payment');
const PaymentAttempt = require('../models/PaymentAttempt');
const { getRedisClient } = require('../config/redis');
const { IDEMPOTENCY_PREFIX } = require('../middleware/idempotency.middleware');
const { runPaymentOrchestration } = require('./retry.service');
const {
  ValidationError,
  NotFoundError,
  InvalidStateTransitionError,
  LockUnavailableError,
} = require('../utils/errors');
const logger = require('../utils/logger');

const IDEMPOTENCY_TTL = Number(process.env.IDEMPOTENCY_TTL_SECONDS) || 86400;
const LOCK_TTL = Number(process.env.LOCK_TTL_SECONDS) || 15;

// Strict transitions for direct API-driven changes (process, cancel).
// These represent OUR system deciding the payment's fate.
const VALID_TRANSITIONS = {
  CREATED: ['PROCESSING', 'CANCELLED'],
  PROCESSING: ['SUCCESS', 'FAILED'],
  SUCCESS: [],
  FAILED: ['PROCESSING'],
  CANCELLED: [],
};

// More permissive transitions for webhook-driven changes. A webhook
// represents the GATEWAY's own ground truth arriving asynchronously - it
// can legitimately confirm an outcome our strict internal state machine
// wouldn't otherwise allow, e.g. a gateway we gave up on (FAILED) actually
// went through and tells us so later. CANCELLED and SUCCESS stay final
// even for webhooks - once cancelled, nothing overrides that; a duplicate
// SUCCESS webhook on an already-SUCCESS payment is handled as an idempotent
// no-op in applyWebhookTransition rather than a hard rejection.
const WEBHOOK_VALID_TRANSITIONS = {
  CREATED: ['SUCCESS', 'FAILED', 'PROCESSING'],
  PROCESSING: ['SUCCESS', 'FAILED'],
  SUCCESS: [],
  FAILED: ['SUCCESS'],
  CANCELLED: [],
};

function assertValidTransition(from, to, transitionMap = VALID_TRANSITIONS) {
  const allowed = transitionMap[from] || [];
  if (!allowed.includes(to)) {
    throw new InvalidStateTransitionError(from, to);
  }
}

async function transitionStatus(payment, newStatus, extra = {}) {
  assertValidTransition(payment.status, newStatus, VALID_TRANSITIONS);
  payment.status = newStatus;
  Object.assign(payment, extra);
  await payment.save();

  const redis = getRedisClient();
  await redis.set(`payment:${payment.paymentId}`, JSON.stringify(payment), { EX: 3600 });

  logger.info('Payment status transitioned', { paymentId: payment.paymentId, status: newStatus });
  return payment;
}

/**
 * Used exclusively by the webhook service. Same mechanics as
 * transitionStatus, but validated against the more permissive
 * WEBHOOK_VALID_TRANSITIONS map, and idempotent: a webhook confirming a
 * status the payment is already in is a no-op success, not an error -
 * gateways commonly redeliver webhooks, and duplicate delivery shouldn't
 * be treated as a failure.
 */
async function applyWebhookTransition(payment, newStatus, extra = {}) {
  if (payment.status === newStatus) {
    logger.info('Webhook confirms already-current status - idempotent no-op', {
      paymentId: payment.paymentId,
      status: newStatus,
    });
    return payment;
  }

  assertValidTransition(payment.status, newStatus, WEBHOOK_VALID_TRANSITIONS);
  payment.status = newStatus;
  Object.assign(payment, extra);
  await payment.save();

  const redis = getRedisClient();
  await redis.set(`payment:${payment.paymentId}`, JSON.stringify(payment), { EX: 3600 });

  logger.info('Payment status transitioned via webhook', {
    paymentId: payment.paymentId,
    status: newStatus,
  });
  return payment;
}

async function createPayment({ orderId, amount, currency, customerId, idempotencyKey, metadata }) {
  if (!orderId || !amount || !customerId) {
    throw new ValidationError('orderId, amount and customerId are required');
  }
  if (typeof amount !== 'number' || amount <= 0 || !Number.isInteger(amount)) {
    throw new ValidationError('amount must be a positive integer in the smallest currency unit');
  }

  const paymentId = `PAY-${uuidv4().split('-')[0].toUpperCase()}`;

  const payment = await Payment.create({
    paymentId,
    orderId,
    amount,
    currency: currency || 'INR',
    customerId,
    idempotencyKey,
    metadata: metadata || {},
    status: 'CREATED',
  });

  const redis = getRedisClient();
  await redis.set(`${IDEMPOTENCY_PREFIX}${idempotencyKey}`, paymentId, { EX: IDEMPOTENCY_TTL });
  await redis.set(`payment:${paymentId}`, JSON.stringify(payment), { EX: 3600 });

  logger.info('Payment created', { paymentId, orderId, amount });
  return payment;
}

async function getPayment(paymentId) {
  const redis = getRedisClient();
  const cached = await redis.get(`payment:${paymentId}`).catch(() => null);
  if (cached) {
    return JSON.parse(cached);
  }

  const payment = await Payment.findOne({ paymentId });
  if (!payment) throw new NotFoundError(`Payment ${paymentId} not found`);

  await redis.set(`payment:${paymentId}`, JSON.stringify(payment), { EX: 3600 });
  return payment;
}

async function listPayments({ customerId, status, page = 1, limit = 20 }) {
  const filter = {};
  if (customerId) filter.customerId = customerId;
  if (status) filter.status = status;

  const skip = (Number(page) - 1) * Number(limit);
  const [items, total] = await Promise.all([
    Payment.find(filter).sort({ createdAt: -1 }).skip(skip).limit(Number(limit)),
    Payment.countDocuments(filter),
  ]);

  return { items, total, page: Number(page), limit: Number(limit) };
}

async function getAttempts(paymentId) {
  const payment = await Payment.findOne({ paymentId });
  if (!payment) throw new NotFoundError(`Payment ${paymentId} not found`);
  return PaymentAttempt.find({ paymentId }).sort({ attemptNumber: 1 });
}

async function withPaymentLock(paymentId, fn) {
  const redis = getRedisClient();
  const lockKey = `lock:payment:${paymentId}`;
  const lockValue = uuidv4();

  const acquired = await redis.set(lockKey, lockValue, { NX: true, EX: LOCK_TTL });
  if (!acquired) {
    throw new LockUnavailableError();
  }

  try {
    return await fn();
  } finally {
    const current = await redis.get(lockKey);
    if (current === lockValue) {
      await redis.del(lockKey);
    }
  }
}

async function processPayment(paymentId) {
  return withPaymentLock(paymentId, async () => {
    const payment = await Payment.findOne({ paymentId });
    if (!payment) throw new NotFoundError(`Payment ${paymentId} not found`);

    if (!['CREATED', 'FAILED'].includes(payment.status)) {
      throw new InvalidStateTransitionError(payment.status, 'PROCESSING');
    }

    await transitionStatus(payment, 'PROCESSING');

    const result = await runPaymentOrchestration(payment);

    if (result.finalStatus === 'SUCCESS') {
      await transitionStatus(payment, 'SUCCESS', {
        selectedGateway: result.selectedGateway,
        failureReason: null,
      });
    } else {
      await transitionStatus(payment, 'FAILED', {
        selectedGateway: result.selectedGateway,
        failureReason: result.failureReason,
      });
    }

    return { payment, attempts: result.attempts };
  });
}

async function cancelPayment(paymentId) {
  const payment = await Payment.findOne({ paymentId });
  if (!payment) throw new NotFoundError(`Payment ${paymentId} not found`);
  return transitionStatus(payment, 'CANCELLED');
}

module.exports = {
  createPayment,
  getPayment,
  listPayments,
  getAttempts,
  processPayment,
  cancelPayment,
  transitionStatus,
  applyWebhookTransition,
  VALID_TRANSITIONS,
  WEBHOOK_VALID_TRANSITIONS,
};