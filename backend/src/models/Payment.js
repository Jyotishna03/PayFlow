const mongoose = require('mongoose');

const PAYMENT_STATUSES = ['CREATED', 'PROCESSING', 'SUCCESS', 'FAILED', 'CANCELLED'];

const paymentSchema = new mongoose.Schema(
  {
    paymentId: { type: String, required: true, unique: true, index: true },
    orderId: { type: String, required: true, index: true },
    // Amount stored in smallest currency unit (paise for INR) to avoid float math
    amount: { type: Number, required: true, min: 1 },
    currency: { type: String, required: true, default: 'INR' },
    customerId: { type: String, required: true, index: true },
    status: {
      type: String,
      enum: PAYMENT_STATUSES,
      default: 'CREATED',
      index: true,
    },
    selectedGateway: { type: String, default: null },
    idempotencyKey: { type: String, required: true, unique: true, index: true },
    failureReason: { type: String, default: null },
    metadata: { type: mongoose.Schema.Types.Mixed, default: {} },
  },
  { timestamps: true }
);

paymentSchema.statics.STATUSES = PAYMENT_STATUSES;

module.exports = mongoose.model('Payment', paymentSchema);
module.exports.PAYMENT_STATUSES = PAYMENT_STATUSES;
