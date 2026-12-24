// Reads the uploaded JSON file from Blob Storage and validates its structure.
import { blobs, log } from '../lib/db.mjs';

const ID = /^[A-Za-z0-9_-]{1,64}$/;
const PAYMENT_METHODS = ['CREDIT_CARD', 'DEBIT_CARD'];
const DELIVERY_TYPES = ['STANDARD', 'EXPRESS'];

export function validate(order) {
  const errors = [];
  if (!order || typeof order !== 'object' || Array.isArray(order)) {
    return { errors: ['Order must be a JSON object'], items: [] };
  }
  if (!ID.test(order.orderId ?? '')) errors.push('orderId is missing or invalid');
  if (!ID.test(order.customerId ?? '')) errors.push('customerId is missing or invalid');
  if (!PAYMENT_METHODS.includes(order.paymentMethod)) errors.push('paymentMethod is not supported');
  if (!DELIVERY_TYPES.includes(order.deliveryType)) errors.push('deliveryType is not supported');

  // Lines with the same product are merged: one stock update per product.
  const merged = new Map();
  if (!Array.isArray(order.items) || order.items.length === 0) {
    errors.push('items must be a non-empty array');
  } else {
    for (const [index, item] of order.items.entries()) {
      if (!ID.test(item?.productId ?? '')) errors.push(`items[${index}].productId is invalid`);
      else if (!Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > 100) {
        errors.push(`items[${index}].quantity must be an integer between 1 and 100`);
      } else merged.set(item.productId, (merged.get(item.productId) ?? 0) + item.quantity);
    }
    if (merged.size > 25) errors.push('an order can contain at most 25 different products');
  }
  return { errors, items: [...merged].map(([productId, quantity]) => ({ productId, quantity })) };
}

export const handler = async ({ container, name }) => {
  const text = await blobs().read(container, name);

  let order = null;
  let result;
  try {
    order = JSON.parse(text);
    result = validate(order);
  } catch {
    result = { errors: ['File is not valid JSON'], items: [] };
  }

  const valid = result.errors.length === 0;
  log('order validated', { name, valid, errors: result.errors });

  return {
    valid,
    errors: result.errors,
    order: {
      orderId: typeof order?.orderId === 'string' ? order.orderId.slice(0, 64) : 'UNKNOWN',
      customerId: typeof order?.customerId === 'string' ? order.customerId.slice(0, 64) : 'UNKNOWN',
      items: result.items,
      paymentMethod: order?.paymentMethod ?? null,
      deliveryType: order?.deliveryType ?? null,
      // Test switches for the simulated payment / notification providers.
      simulatePayment: order?.simulatePayment ?? 'SUCCESS',
      simulateNotification: order?.simulateNotification ?? 'SUCCESS',
    },
  };
};
