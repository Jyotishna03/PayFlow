const mongoose = require('mongoose');

const gatewaySchema = new mongoose.Schema(
  {
    name: { type: String, required: true, unique: true },
    successRate: { type: Number, required: true, min: 0, max: 1 },
    averageLatencyMs: { type: Number, required: true, default: 200 },
    isActive: { type: Boolean, default: true },
    priority: { type: Number, default: 1 },
    failureCount: { type: Number, default: 0 },
    successCount: { type: Number, default: 0 },
    consecutiveFailures: { type: Number, default: 0 },
    circuitOpenUntil: { type: Date, default: null },
    lastCheckedAt: { type: Date, default: Date.now },
  },
  { timestamps: true }
);

gatewaySchema.methods.recordResult = function (success) {
  this.lastCheckedAt = new Date();
  if (success) {
    this.successCount += 1;
    this.consecutiveFailures = 0;
    this.circuitOpenUntil = null; // recovered - close the circuit
  } else {
    this.failureCount += 1;
    this.consecutiveFailures += 1;
  }
  return this.save();
};

gatewaySchema.methods.tripCircuitIfUnhealthy = function (threshold, cooldownMs) {
  if (this.consecutiveFailures >= threshold) {
    this.circuitOpenUntil = new Date(Date.now() + cooldownMs);
  }
  return this.save();
};

gatewaySchema.methods.isCircuitOpen = function () {
  return Boolean(this.circuitOpenUntil && this.circuitOpenUntil > new Date());
};

gatewaySchema.methods.healthScore = function () {
  const total = this.successCount + this.failureCount;
  if (total === 0) return this.successRate; // no live data yet, use configured rate
  return this.successCount / total;
};

module.exports = mongoose.model('Gateway', gatewaySchema);