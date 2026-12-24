// Runs once per order line inside the For each loop.
import { db, log } from '../lib/db.mjs';

export const handler = async ({ productId, quantity }) => {
  const product = await db().get('products', productId);
  const available = Boolean(product) && product.availableQuantity >= quantity;
  log('product checked', { productId, quantity, available });
  return { productId, quantity, available, unitPriceCents: product?.unitPriceCents ?? 0 };
};
