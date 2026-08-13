const Gateway = require('../models/Gateway');
const logger = require('../utils/logger');

const NON_RETRYABLE = new Set(['DECLINED']);
const GATEWAY_TIMEOUT_MS = Number(process.env.GATEWAY_TIMEOUT_MS) || 800;
const UNHEALTHY_THRESHOLD = Number(process.env.GATEWAY_UNHEALTHY_THRESHOLD) || 3;
const CIRCUIT_COOLDOWN_MS = Number(process.env.GATEWAY_CIRCUIT_COOLDOWN_MS) || 30000;

function isRetryable(status) {
  return !NON_RETRYABLE.has(status) && status !== 'SUCCESS';
}

/**
 * Sleep that can be cancelled via AbortSignal - this is what makes the
 * timeout REAL instead of a randomly-chosen label. If the signal fires
 * before the timer resolves, the promise rejects and callGateway treats
 * that as a genuine TIMEOUT.
 */
function abortableSleep(ms, signal) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener('abort', () => {
      clearTimeout(timer);
      reject(new Error('GATEWAY_TIMEOUT'));
    });
  });
}

/**
 * Returns gateways eligible for this run: active AND not circuit-open.
 * Ordered by priority first, then by live health score (successCount /
 * total calls) so a gateway that's been failing a lot gets tried later
 * than an equal-priority gateway that's been healthy. This is what makes
 * "gateway health tracking" actually affect routing instead of just
 * being stored and ignored.
 */
async function getActiveGateways() {
  const gateways = await Gateway.find({ isActive: true }).sort({ priority: 1 });

  const available = gateways.filter((g) => !g.isCircuitOpen());
  const skipped = gateways.filter((g) => g.isCircuitOpen());

  if (skipped.length > 0) {
    logger.warn('Skipping circuit-open gateways', {
      skipped: skipped.map((g) => g.name),
    });
  }

  if (available.length === 0) {
    throw new Error('No healthy gateways available. All gateways are circuit-open or inactive.');
  }

  // Stable sort: priority first (already sorted by Mongo), then health score
  // descending within groups of equal priority.
  return available.sort((a, b) => {
    if (a.priority !== b.priority) return a.priority - b.priority;
    return b.healthScore() - a.healthScore();
  });
}

/**
 * Simulates a single call to a payment gateway, with a REAL enforced
 * timeout via AbortController - if the simulated work takes longer than
 * GATEWAY_TIMEOUT_MS, the call is aborted and classified as TIMEOUT.
 * This replaces the old behavior where TIMEOUT was just one of several
 * randomly-chosen failure labels with no actual timing behind it.
 */
async function callGateway(gateway, payment) {
  const start = Date.now();
  const controller = new AbortController();
  const timeoutTimer = setTimeout(() => controller.abort(), GATEWAY_TIMEOUT_MS);

  let status;
  let responseCode;
  let failureReason = null;

  try {
    // Simulate network latency around the gateway's configured average.
    // Occasionally (proportional to a "slow" gateway) this exceeds the
    // timeout window on purpose, so TIMEOUT is a real, reproducible outcome.
    const jitter = Math.random() * 100;
    const simulatedLatency = Math.max(20, gateway.averageLatencyMs / 4 + jitter);
    // Small chance of an artificial slow-path to actually exercise the timeout
    const slowPathChance = Math.random();
    const effectiveLatency = slowPathChance < 0.08 ? simulatedLatency + GATEWAY_TIMEOUT_MS + 200 : simulatedLatency;

    await abortableSleep(effectiveLatency, controller.signal);

    const roll = Math.random();
    const success = roll < gateway.successRate;

    if (success) {
      status = 'SUCCESS';
      responseCode = '00';
    } else {
      const failureRoll = Math.random();
      if (failureRoll < 0.45) {
        status = 'DECLINED';
        responseCode = '05';
        failureReason = 'Card declined by issuer';
      } else if (failureRoll < 0.75) {
        status = 'GATEWAY_ERROR';
        responseCode = '5xx';
        failureReason = 'Gateway internal error';
      } else {
        status = 'NETWORK_ERROR';
        responseCode = 'NET';
        failureReason = 'Network error reaching gateway';
      }
    }
  } catch (err) {
    // This branch only fires when abortableSleep actually rejected because
    // the AbortController fired - i.e. a genuine, enforced timeout.
    status = 'TIMEOUT';
    responseCode = 'TO1';
    failureReason = `Gateway did not respond within ${GATEWAY_TIMEOUT_MS}ms`;
  } finally {
    clearTimeout(timeoutTimer);
  }

  const latencyMs = Date.now() - start;
  const success = status === 'SUCCESS';

  await gateway.recordResult(success);
  if (!success) {
    await gateway.tripCircuitIfUnhealthy(UNHEALTHY_THRESHOLD, CIRCUIT_COOLDOWN_MS);
    if (gateway.isCircuitOpen()) {
      logger.warn('Gateway circuit opened due to consecutive failures', {
        gateway: gateway.name,
        consecutiveFailures: gateway.consecutiveFailures,
        cooldownMs: CIRCUIT_COOLDOWN_MS,
      });
    }
  }

  logger.info('Gateway call completed', {
    paymentId: payment.paymentId,
    gateway: gateway.name,
    status,
    latencyMs,
    healthScore: gateway.healthScore(),
  });

  return {
    gateway: gateway.name,
    status,
    responseCode,
    failureReason,
    latencyMs,
    retryable: isRetryable(status),
  };
}

module.exports = {
  getActiveGateways,
  callGateway,
  isRetryable,
};