const mongoose = require('mongoose');

const webhookEventSchema = new mongoose.Schema(
  {
    gateway: { type: String, required: true },
    paymentId: { type: String, required: true, index: true },
    status: { type: String, required: true },
    rawPayload: { type: mongoose.Schema.Types.Mixed, default: {} },
    applied: { type: Boolean, default: false },
    appliedReason: { type: String, default: null },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

module.exports = mongoose.model('WebhookEvent', webhookEventSchema);