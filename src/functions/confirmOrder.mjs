import { db, log } from '../lib/db.mjs';

export const handler = async ({ orderId, transactionId }) => {
  const order = await db().get('orders', orderId);
  if (order.status !== 'CONFIRMED') {
    if (order.status !== 'INVENTORY_RESERVED') throw new Error(`Cannot confirm a ${order.status} order`);
    await db().replace('orders', { ...order, status: 'CONFIRMED', transactionId, processedAt: new Date().toISOString() });
  }
  log('order confirmed', { orderId });
  return { status: 'CONFIRMED' };
};
