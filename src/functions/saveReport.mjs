import { blobs, log } from '../lib/db.mjs';

export const handler = async ({ summary }) => {
  const report = {
    ...summary,
    totalRevenue: (summary.totalRevenueCents / 100).toFixed(2),
    currency: 'USD',
    note: summary.totalProcessedOrders === 0 ? 'No orders were processed in this period' : undefined,
    generatedAt: new Date().toISOString(),
  };
  const name = `${report.periodEnd.slice(0, 10)}/summary-${report.periodEnd.replace(/[:.]/g, '-')}.json`;
  await blobs().write('reports', name, JSON.stringify(report, null, 2));
  log('report saved', { name });
  return { name, report };
};
