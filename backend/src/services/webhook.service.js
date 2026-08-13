const Payment = require('../models/Payment');
const WebhookEvent = require('../models/WebhookEvent');
const { applyWebhookTransition } = require('./payment.service');
const logger = require('../utils/logger');

const WEBHOOK_STATUS_MAP = {
  SUCCESS: 'SUCCESS',
  FAILED: 'FAILED',
  CANCELLED: 'CANCELLED',
};

async function handleWebhook({ gateway, paymentId, status, rawPayload }) {
  const event = await WebhookEvent.create({
    gateway,
    paymentId,
    status,
    rawPayload: rawPayload || {},
  });

  const payment = await Payment.findOne({ paymentId });
  if (!payment) {
    event.appliedReason = 'Payment not found';
    await event.save();
    logger.warn('Webhook received for unknown payment', { paymentId, gateway });
    return { event, applied: false, reason: 'Payment not found' };
  }

  const mappedStatus = WEBHOOK_STATUS_MAP[status];
  if (!mappedStatus) {
    event.appliedReason = `Unrecognized status: ${status}`;
    await event.save();
    return { event, applied: false, reason: `Unrecognized status: ${status}` };
  }

  try {
    await applyWebhookTransition(payment, mappedStatus, {
      selectedGateway: payment.selectedGateway || gateway,
    });
    event.applied = true;
    event.appliedReason = 'Applied successfully';
    await event.save();
    logger.info('Webhook applied to payment', { paymentId, gateway, newStatus: mappedStatus });
    return { event, applied: true, payment };
  } catch (err) {
    event.appliedReason = err.message;
    await event.save();
    logger.warn('Webhook rejected - invalid state transition', {
      paymentId,
      gateway,
      attemptedStatus: mappedStatus,
      currentStatus: payment.status,
    });
    return { event, applied: false, reason: err.message };
  }
}

module.exports = { handleWebhook };