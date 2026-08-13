const cron = require('node-cron');
const reconciliationService = require('../services/reconciliation.service');
const logger = require('../utils/logger');

/**
 * Runs reconciliation on a cron schedule instead of only via the manual
 * POST /reconciliation/run endpoint. Default: every 5 minutes.
 * The manual endpoint stays too - useful for on-demand checks / demos -
 * but production systems shouldn't depend on someone remembering to call it.
 */
function startReconciliationJob() {
  const schedule = process.env.RECONCILIATION_CRON || '*/5 * * * *';

  if (!cron.validate(schedule)) {
    logger.error('Invalid RECONCILIATION_CRON expression, scheduler not started', { schedule });
    return null;
  }

  const task = cron.schedule(schedule, async () => {
    try {
      const mismatches = await reconciliationService.reconcile();
      if (mismatches.length > 0) {
        logger.warn('Scheduled reconciliation found mismatches', { count: mismatches.length, mismatches });
      } else {
        logger.info('Scheduled reconciliation run - no mismatches found');
      }
    } catch (err) {
      logger.error('Scheduled reconciliation run failed', { message: err.message });
    }
  });

  logger.info('Reconciliation cron job started', { schedule });
  return task;
}

module.exports = { startReconciliationJob };