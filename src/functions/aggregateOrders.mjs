// Reporting period: the half-open window [end - REPORT_WINDOW_HOURS, end).
import { db, log } from '../lib/db.mjs';

export const handler = async ({ scheduledTime }) => {
  const end = scheduledTime ? new Date(scheduledTime) : new Date();
  const hours = Number(process.env.REPORT_WINDOW_HOURS ?? 24);
  const summary = {
    periodStart: new Date(end.getTime() - hours * 3600_000).toISOString(),
    periodEnd: end.toISOString(),
    totalProcessedOrders: 0,
    successfulOrders: 0,
    rejectedOrders: 0,
    failedOrders: 0,
    totalRevenueCents: 0,
    rejectionReasons: {},
  };
  for (const order of await db().ordersProcessedBetween(summary.periodStart, summary.periodEnd)) {
    summary.totalProcessedOrders += 1;
    if (order.status === 'CONFIRMED') {
      summary.successfulOrders += 1;
      summary.totalRevenueCents += order.totalCents;
    } else {
      if (order.status === 'REJECTED') summary.rejectedOrders += 1;
      else summary.failedOrders += 1;
      summary.rejectionReasons[order.reason] = (summary.rejectionReasons[order.reason] ?? 0) + 1;
    }
  }
  log('orders aggregated', summary);
  return summary;
};
