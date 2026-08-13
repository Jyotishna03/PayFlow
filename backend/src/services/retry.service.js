const PaymentAttempt = require('../models/PaymentAttempt');
const { getActiveGateways, callGateway } = require('./gateway.service');
const logger = require('../utils/logger');

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function backoffDelay(attemptNumber, baseDelayMs) {
  const exp = baseDelayMs * 2 ** (attemptNumber - 1);
  const jitter = exp * 0.2 * Math.random();
  return Math.round(exp + jitter);
}

async function runPaymentOrchestration(payment, options = {}) {
  const maxAttempts = options.maxAttempts || Number(process.env.RETRY_MAX_ATTEMPTS) || 3;
  const baseDelayMs = options.baseDelayMs || Number(process.env.RETRY_BASE_DELAY_MS) || 1000;

  let gateways;
  try {
    gateways = await getActiveGateways();
  } catch (err) {
    // All gateways are circuit-open or none are configured - this is a
    // legitimate FAILED outcome, not a server error, so we handle it here
    // instead of letting it bubble up as an unhandled 500.
    logger.error('No gateways available for orchestration', {
      paymentId: payment.paymentId,
      reason: err.message,
    });
    return {
      finalStatus: 'FAILED',
      selectedGateway: null,
      failureReason: err.message,
      attempts: [],
    };
  }

  const attempts = [];
  let gatewayIndex = 0;
  let attemptNumber = 0;
  let lastResult = null;

  while (attemptNumber < maxAttempts && gatewayIndex < gateways.length) {
    attemptNumber += 1;
    const gateway = gateways[gatewayIndex];

    const result = await callGateway(gateway, payment);
    lastResult = result;

    const attemptRecord = await PaymentAttempt.create({
      paymentId: payment.paymentId,
      gateway: result.gateway,
      attemptNumber,
      status: result.status,
      responseCode: result.responseCode,
      failureReason: result.failureReason,
      latencyMs: result.latencyMs,
      retryable: result.retryable,
    });
    attempts.push(attemptRecord);

    if (result.status === 'SUCCESS') {
      return { finalStatus: 'SUCCESS', selectedGateway: gateway.name, attempts };
    }

    if (!result.retryable) {
      logger.info('Non-retryable failure, stopping orchestration', {
        paymentId: payment.paymentId,
        status: result.status,
      });
      break;
    }

    if (attemptNumber < maxAttempts) {
      const delay = backoffDelay(attemptNumber, baseDelayMs);
      logger.info('Retrying after backoff', {
        paymentId: payment.paymentId,
        nextAttempt: attemptNumber + 1,
        delayMs: delay,
      });
      await sleep(delay);
      gatewayIndex = Math.min(gatewayIndex + 1, gateways.length - 1);
    }
  }

  return {
    finalStatus: 'FAILED',
    selectedGateway: lastResult ? lastResult.gateway : null,
    failureReason: lastResult ? lastResult.failureReason : 'No gateways available',
    attempts,
  };
}

module.exports = { runPaymentOrchestration, backoffDelay };