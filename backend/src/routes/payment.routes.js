const express = require('express');
const controller = require('../controllers/payment.controller');
const { idempotencyMiddleware } = require('../middleware/idempotency.middleware');

const router = express.Router();

// Payments
router.post('/payments', idempotencyMiddleware, controller.createPayment);
router.get('/payments', controller.listPayments);
router.get('/payments/:paymentId', controller.getPayment);
router.post('/payments/:paymentId/process', controller.processPayment);
router.post('/payments/:paymentId/cancel', controller.cancelPayment);
router.get('/payments/:paymentId/attempts', controller.getAttempts);

// Gateways
router.get('/gateways', controller.listGateways);

// Webhooks
router.post('/webhooks/:gateway', controller.handleWebhook);

// Reconciliation
router.post('/reconciliation/run', controller.reconcile);

// Health
router.get('/health', controller.healthCheck);

module.exports = router;
