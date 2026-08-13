/**
 * Run with: npm run seed:gateways
 * Populates the Gateway collection with three simulated gateways
 * matching the priority/success-rate profile from the design doc.
 */
require('dotenv').config();
const mongoose = require('mongoose');
const connectDB = require('../config/db');
const Gateway = require('../models/Gateway');

const GATEWAYS = [
  { name: 'GatewayA', successRate: 0.9, averageLatencyMs: 250, priority: 1 },
  { name: 'GatewayB', successRate: 0.75, averageLatencyMs: 400, priority: 2 },
  { name: 'GatewayC', successRate: 0.95, averageLatencyMs: 180, priority: 3 },
];

async function seed() {
  await connectDB();

  for (const g of GATEWAYS) {
    await Gateway.findOneAndUpdate(
      { name: g.name },
      { $set: g, $setOnInsert: { failureCount: 0, successCount: 0 } },
      { upsert: true, new: true }
    );
    console.log(`Seeded ${g.name}`);
  }

  await mongoose.connection.close();
  console.log('Done.');
}

seed().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
