// Ends an order that will not be confirmed. Also the Saga compensation step:
// releases reserved stock and refunds a charge, exactly once (safe to run again).
import { db, log } from '../lib/db.mjs';
import { reservationId } from './reserveInventory.mjs';

async function releaseStock(orderId) {
  for (let attempt = 1; attempt <= 5; attempt += 1) {
    const reservation = await db().get('products', reservationId(orderId));
    if (!reservation || reservation.released) return false;
    const products = [];
    for (const item of reservation.items) {
      const product = await db().get('products', item.productId);
      products.push({ ...product, availableQuantity: product.availableQuantity + item.quantity });
    }
    const result = await db().productBatch({ replace: [...products, { ...reservation, released: true }] });
    if (result === 'OK') return true;
  }
  const error = new Error('Too many concurrent stock updates');
  error.status = 503;
  throw error;
}

export const handler = async ({ orderId, customerId, status, reason, details, runId, invalid }) => {
  const processedAt = new Date().toISOString();

  // Invalid files get their own id so a corrected file can reuse the orderId.
  if (invalid) {
    const id = `INVALID:${orderId}:${runId}`;
    await db().create('orders', {
      id, orderId: id, originalOrderId: orderId, customerId, status, reason, details, runId, totalCents: 0, processedAt,
    });
    return { recordId: id, status, reason };
  }

  const order = await db().get('orders', orderId);
  if (!order || order.runId !== runId) throw new Error(`Order ${orderId} is not owned by this run`);
  if (!['PROCESSING', 'INVENTORY_RESERVED'].includes(order.status)) {
    return { recordId: orderId, status: order.status, reason: order.reason }; // already closed
  }
  const released = await releaseStock(orderId);
  const payment = await db().get('payments', orderId);
  if (payment?.status === 'CHARGED') {
    await db().upsert('payments', { ...payment, status: 'REFUNDED', refundedAt: processedAt });
  }
  await db().replace('orders', { ...order, status, reason, processedAt });
  log('order closed', { orderId, status, reason, stockReleased: released });
  return { recordId: orderId, status, reason };
};
