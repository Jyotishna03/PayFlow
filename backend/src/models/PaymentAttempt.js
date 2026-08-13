const mongoose = require('mongoose');

const ATTEMPT_STATUSES = ['SUCCESS', 'DECLINED', 'TIMEOUT', 'GATEWAY_ERROR', 'NETWORK_ERROR'];

const paymentAttemptSchema = new mongoose.Schema(
  {
    paymentId: { type: String, required: true, index: true },
    gateway: { type: String, required: true },
    attemptNumber: { type: Number, required: true },
    status: { type: String, enum: ATTEMPT_STATUSES, required: true },
    responseCode: { type: String, default: null },
    failureReason: { type: String, default: null },
    latencyMs: { type: Number, required: true },
    retryable: { type: Boolean, default: false },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

module.exports = mongoose.model('PaymentAttempt', paymentAttemptSchema);
module.exports.ATTEMPT_STATUSES = ATTEMPT_STATUSES;
