import { calculate } from '../lib/money.mjs';
import { log } from '../lib/db.mjs';

export const handler = async ({ items, deliveryType }) => {
  const pricing = calculate(items, deliveryType);
  log('total calculated', { totalCents: pricing.totalCents });
  return pricing;
};
