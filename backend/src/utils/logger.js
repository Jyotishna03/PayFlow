/**
 * Lightweight structured logger.
 * Every log line is a single JSON object -> easy to grep / ship to a log pipeline.
 */

function timestamp() {
  return new Date().toISOString();
}

function log(level, message, meta = {}) {
  const entry = {
    level,
    message,
    timestamp: timestamp(),
    ...meta,
  };
  const line = JSON.stringify(entry);

  if (level === 'error') {
    console.error(line);
  } else if (level === 'warn') {
    console.warn(line);
  } else {
    console.log(line);
  }
}

module.exports = {
  info: (message, meta) => log('info', message, meta),
  warn: (message, meta) => log('warn', message, meta),
  error: (message, meta) => log('error', message, meta),
  debug: (message, meta) => {
    if (process.env.NODE_ENV !== 'production') log('debug', message, meta);
  },
};
