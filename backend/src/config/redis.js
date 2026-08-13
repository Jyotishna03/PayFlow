const { createClient } = require('redis');
const logger = require('../utils/logger');

let client;

async function connectRedis() {
  const url = process.env.REDIS_URL || 'redis://127.0.0.1:6379';

  client = createClient({
    url,
    socket: {
      reconnectStrategy: (retries) => {
        // Exponential backoff capped at 5s, same idea we use for gateway retries
        const delay = Math.min(1000 * 2 ** retries, 5000);
        logger.warn(`Redis reconnect attempt #${retries}, retrying in ${delay}ms`);
        return delay;
      },
    },
  });

  client.on('error', (err) => logger.error(`Redis error: ${err.message}`));
  client.on('connect', () => logger.info(`Redis connected -> ${url}`));

  await client.connect();
  return client;
}

function getRedisClient() {
  if (!client) {
    throw new Error('Redis client not initialized. Call connectRedis() first.');
  }
  return client;
}

module.exports = { connectRedis, getRedisClient };
