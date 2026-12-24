// Idempotency gate: only one workflow run can ever own a given orderId.
import { db, log } from '../lib/db.mjs';

export const handler = async ({ order, runId }) => {
  const created = await db().create('orders', {
    id: order.orderId,
    orderId: order.orderId,
    customerId: order.customerId,
    status: 'PROCESSING',
    deliveryType: order.deliveryType,
    paymentMethod: order.paymentMethod,
    requestedItems: order.items,
    runId,
    createdAt: new Date().toISOString(),
  });
  if (created) return { duplicate: false };

  const existing = await db().get('orders', order.orderId);
  // A retry of this same run is not a duplicate.
  const duplicate = existing?.runId !== runId;
  log('order already registered', { orderId: order.orderId, duplicate });
  return { duplicate };
};
