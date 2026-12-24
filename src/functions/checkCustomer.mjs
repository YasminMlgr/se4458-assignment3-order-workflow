import { db, log } from '../lib/db.mjs';

export const handler = async ({ customerId }) => {
  const customer = await db().get('customers', customerId);
  const eligible = customer?.eligibilityStatus === 'ELIGIBLE';
  const reason = eligible ? null : customer ? 'CUSTOMER_BLOCKED' : 'CUSTOMER_NOT_FOUND';
  log('customer checked', { customerId, eligible, reason });
  return { eligible, reason };
};
