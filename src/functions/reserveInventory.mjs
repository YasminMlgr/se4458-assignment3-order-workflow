// Atomically deducts stock for ALL lines, or for none. A reservation document makes it idempotent.
import { db, log, PRODUCT_PK } from '../lib/db.mjs';

export const reservationId = (orderId) => `reservation:${orderId}`;

async function reserve(orderId, items) {
  for (let attempt = 1; attempt <= 5; attempt += 1) {
    if (await db().get('products', reservationId(orderId))) return true; // done by an earlier attempt
    const products = [];
    for (const item of items) {
      const product = await db().get('products', item.productId);
      if (!product || product.availableQuantity < item.quantity) return false;
      products.push({ ...product, availableQuantity: product.availableQuantity - item.quantity });
    }
    const result = await db().productBatch({
      create: { id: reservationId(orderId), pk: PRODUCT_PK, orderId, items, released: false },
      replace: products,
    });
    if (result === 'OK' || result === 'EXISTS') return true;
    log('stock changed while reserving, trying again', { orderId, attempt });
  }
  const error = new Error('Too many concurrent stock updates');
  error.status = 503; // the workflow retries 5xx answers
  throw error;
}

export const handler = async ({ orderId, pricing }) => {
  const items = pricing.items.map(({ productId, quantity }) => ({ productId, quantity }));
  if (!(await reserve(orderId, items))) {
    log('stock sold out before reservation', { orderId });
    return { reserved: false };
  }
  const order = await db().get('orders', orderId);
  if (order.status === 'PROCESSING') {
    // Price snapshot: later product price changes never alter this order.
    await db().replace('orders', { ...order, status: 'INVENTORY_RESERVED', ...pricing });
  }
  log('inventory reserved', { orderId });
  return { reserved: true };
};
