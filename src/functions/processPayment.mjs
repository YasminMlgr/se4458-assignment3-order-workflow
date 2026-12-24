// Simulated payment provider. One payment document per orderId guarantees a single charge.
import { db, log } from '../lib/db.mjs';

function paymentError(name, message, status) {
  const error = new Error(message);
  error.name = name;
  error.status = status; // 503 is retried by the workflow, 402 is not
  return error;
}

export const handler = async ({ orderId, amountCents, paymentMethod, simulate }) => {
  const previous = await db().get('payments', orderId);
  if (previous?.status === 'CHARGED') {
    log('payment already taken, not charging again', { orderId });
    return { transactionId: previous.transactionId, attempts: previous.attempts };
  }
  const attempts = (previous?.attempts ?? 0) + 1;
  const payment = { id: orderId, orderId, amountCents, paymentMethod, attempts, status: 'PENDING' };
  await db().upsert('payments', payment);
  log('payment attempt', { orderId, attempt: attempts, simulate });

  if (simulate === 'PERMANENT_FAILURE') {
    await db().upsert('payments', { ...payment, status: 'DECLINED' });
    throw paymentError('PermanentPaymentError', 'Card declined', 402);
  }
  if (simulate === 'ALWAYS_TEMPORARY_FAILURE' || (simulate === 'TEMPORARY_FAILURE' && attempts < 3)) {
    throw paymentError('TemporaryPaymentError', `Gateway timeout (attempt ${attempts})`, 503);
  }
  const transactionId = `TX-${orderId}`;
  await db().upsert('payments', { ...payment, status: 'CHARGED', transactionId, chargedAt: new Date().toISOString() });
  return { transactionId, attempts };
};
