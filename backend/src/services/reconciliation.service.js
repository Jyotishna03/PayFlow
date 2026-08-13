const Payment = require('../models/Payment');
const PaymentAttempt = require('../models/PaymentAttempt');
const logger = require('../utils/logger');

/**
 * Finds payments stuck in PROCESSING for longer than `staleMinutes`.
 * In a real system a stuck PROCESSING payment usually means the process
 * crashed mid-flight or a gateway webhook never arrived - reconciliation
 * is the safety net that catches these instead of leaving money in limbo.
 */
async function findStalePayments(staleMinutes = 10) {
  const cutoff = new Date(Date.now() - staleMinutes * 60 * 1000);
  return Payment.find({ status: 'PROCESSING', updatedAt: { $lt: cutoff } });
}

/**
 * Cross-checks each payment's stored status against its most recent
 * attempt record and flags mismatches, e.g. Payment says FAILED but the
 * latest attempt was SUCCESS (a bug we'd want to know about immediately).
 */
async function reconcile() {
  const stale = await findStalePayments();
  const mismatches = [];

  for (const payment of stale) {
    const lastAttempt = await PaymentAttempt.findOne({ paymentId: payment.paymentId }).sort({
      attemptNumber: -1,
    });

    if (lastAttempt && lastAttempt.status === 'SUCCESS' && payment.status !== 'SUCCESS') {
      mismatches.push({
        paymentId: payment.paymentId,
        paymentStatus: payment.status,
        lastAttemptStatus: lastAttempt.status,
        reason: 'Payment stuck despite a successful gateway attempt',
      });
    } else {
      mismatches.push({
        paymentId: payment.paymentId,
        paymentStatus: payment.status,
        lastAttemptStatus: lastAttempt ? lastAttempt.status : 'NONE',
        reason: 'Payment stuck in PROCESSING beyond threshold',
      });
    }
  }

  logger.info('Reconciliation run complete', { staleCount: stale.length });
  return mismatches;
}

module.exports = { findStalePayments, reconcile };
