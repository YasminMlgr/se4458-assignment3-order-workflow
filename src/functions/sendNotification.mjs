// Simulated notification: writes to Application Insights logs and marks the order record.
import { db, log } from '../lib/db.mjs';

async function mark(recordId, notificationStatus) {
  const order = await db().get('orders', recordId);
  await db().replace('orders', { ...order, notificationStatus });
}

export const handler = async ({ recordId, customerId, status, reason, simulate, markFailed }) => {
  if (markFailed) {
    await mark(recordId, 'FAILED');
    return { notified: false };
  }
  if (simulate === 'FAIL') {
    const error = new Error('Notification provider unavailable');
    error.name = 'NotificationError';
    throw error;
  }
  log('customer notification', {
    customerId,
    text: status === 'CONFIRMED'
      ? `Your order ${recordId} is confirmed.`
      : `Your order ${recordId} could not be completed (${reason}).`,
  });
  await mark(recordId, 'SENT');
  return { notified: true };
};
