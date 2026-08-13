const paymentService = require('../services/payment.service');
const Gateway = require('../models/Gateway');
const reconciliationService = require('../services/reconciliation.service');

function ok(res, data, status = 200) {
  return res.status(status).json({ success: true, data });
}

async function createPayment(req, res, next) {
  try {
    const { orderId, amount, currency, customerId, metadata } = req.body;
    const payment = await paymentService.createPayment({
      orderId,
      amount,
      currency,
      customerId,
      metadata,
      idempotencyKey: req.idempotencyKey,
    });
    return ok(res, payment, 201);
  } catch (err) {
    return next(err);
  }
}

async function getPayment(req, res, next) {
  try {
    const payment = await paymentService.getPayment(req.params.paymentId);
    return ok(res, payment);
  } catch (err) {
    return next(err);
  }
}

async function listPayments(req, res, next) {
  try {
    const { customerId, status, page, limit } = req.query;
    const result = await paymentService.listPayments({ customerId, status, page, limit });
    return ok(res, result);
  } catch (err) {
    return next(err);
  }
}

async function processPayment(req, res, next) {
  try {
    const result = await paymentService.processPayment(req.params.paymentId);
    return ok(res, result);
  } catch (err) {
    return next(err);
  }
}

async function cancelPayment(req, res, next) {
  try {
    const payment = await paymentService.cancelPayment(req.params.paymentId);
    return ok(res, payment);
  } catch (err) {
    return next(err);
  }
}

async function getAttempts(req, res, next) {
  try {
    const attempts = await paymentService.getAttempts(req.params.paymentId);
    return ok(res, attempts);
  } catch (err) {
    return next(err);
  }
}

async function listGateways(req, res, next) {
  try {
    const gateways = await Gateway.find().sort({ priority: 1 });
    return ok(res, gateways);
  } catch (err) {
    return next(err);
  }
}

async function handleWebhook(req, res, next) {
  try {
    // Simulated inbound webhook from a gateway confirming a final outcome.
    // In production this would verify a signature header before trusting the body.
    const { gateway } = req.params;
    const { paymentId, status } = req.body;

    if (!paymentId || !status) {
      return res.status(400).json({
        success: false,
        error: { code: 'VALIDATION_ERROR', message: 'paymentId and status are required' },
      });
    }

    const webhookService = require('../services/webhook.service');
    const result = await webhookService.handleWebhook({
      gateway,
      paymentId,
      status,
      rawPayload: req.body,
    });

    return ok(res, {
      received: true,
      applied: result.applied,
      reason: result.reason || null,
      eventId: result.event._id,
    });
  } catch (err) {
    return next(err);
  }
}

async function reconcile(req, res, next) {
  try {
    const mismatches = await reconciliationService.reconcile();
    return ok(res, { mismatches, count: mismatches.length });
  } catch (err) {
    return next(err);
  }
}

async function healthCheck(req, res) {
  return ok(res, { status: 'UP', timestamp: new Date().toISOString() });
}

module.exports = {
  createPayment,
  getPayment,
  listPayments,
  processPayment,
  cancelPayment,
  getAttempts,
  listGateways,
  handleWebhook,
  reconcile,
  healthCheck,
};
