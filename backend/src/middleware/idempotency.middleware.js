const { getRedisClient } = require('../config/redis');
const { ValidationError } = require('../utils/errors');
const Payment = require('../models/Payment');
const logger = require('../utils/logger');

const IDEMPOTENCY_PREFIX = 'idempotency:';

/**
 * Requires an `Idempotency-Key` header on the request.
 * If the key has been seen before, short-circuits and returns the original
 * payment response instead of creating a duplicate.
 * Otherwise attaches req.idempotencyKey and lets the request continue -
 * the controller is responsible for persisting the key -> paymentId mapping
 * once the payment is created.
 */
async function idempotencyMiddleware(req, res, next) {
  try {
    const key = req.header('Idempotency-Key');

    if (!key) {
      throw new ValidationError('Missing required header: Idempotency-Key');
    }

    const redis = getRedisClient();
    const existingPaymentId = await redis.get(`${IDEMPOTENCY_PREFIX}${key}`);

    if (existingPaymentId) {
      const existingPayment = await Payment.findOne({ paymentId: existingPaymentId });
      if (existingPayment) {
        logger.info('Idempotent replay - returning existing payment', {
          idempotencyKey: key,
          paymentId: existingPaymentId,
        });
        res.setHeader('X-Idempotent-Replay', 'true');
        return res.status(200).json({ success: true, data: existingPayment });
      }
    }

    req.idempotencyKey = key;
    return next();
  } catch (err) {
    return next(err);
  }
}

module.exports = { idempotencyMiddleware, IDEMPOTENCY_PREFIX };
