// The mandatory scenarios. `cloud` is the deployed system; orders are only submitted as files.
import { readFileSync } from 'node:fs';
import { seed } from './seed.mjs';

const money = (cents = 0) => `$${(cents / 100).toFixed(2)}`;

export async function runScenarios(cloud) {
  const { db } = cloud;
  const RUN = Date.now();
  const rows = [];
  const record = (test, scenario, input, expected, passed, actual) => {
    rows.push([test, scenario, input, expected, actual, passed ? 'PASS' : 'FAIL']);
    console.log(`${test.padEnd(4)} ${passed ? 'PASS' : 'FAIL'}  ${scenario}: ${actual}`);
  };
  const submit = async (file, label = '') => {
    const name = `${RUN}-${label}${file}`;
    await cloud.upload(name, readFileSync(new URL(`../orders/${file}`, import.meta.url), 'utf8'));
    return name;
  };
  const run = async (file, label) => cloud.waitForRun(await submit(file, label));
  const order = async (id) => (await db.get('orders', id)) ?? {};
  const payment = async (id) => db.get('payments', id);
  const stock = async (id) => (await db.get('products', id)).availableQuantity;

  await seed(db);
  let r, o, p, before, after;

  r = await run('t01-valid.json');
  o = await order('ORD-2001');
  record('T1', 'Valid order', 't01-valid.json', 'CONFIRMED and persisted',
    r.status === 'Succeeded' && o.status === 'CONFIRMED' && o.totalCents === 9000,
    `run ${r.status}, order ${o.status}, total ${money(o.totalCents)}`);

  r = await run('t02-invalid.json');
  const [bad] = await db.query('orders', 'SELECT * FROM c WHERE c.originalOrderId = @id', [{ name: '@id', value: 'ORD-2002' }]);
  record('T2', 'Invalid order', 't02-invalid.json', 'REJECTED (INVALID_ORDER)',
    bad?.status === 'REJECTED' && r.actions.includes('Reject_invalid'),
    `order ${bad?.status ?? 'missing'}, errors: ${bad?.details?.join('; ') ?? '-'}`);

  before = await stock('P500');
  await run('t03-insufficient-stock.json');
  o = await order('ORD-2003');
  after = await stock('P500');
  record('T3', 'Insufficient stock', 't03-insufficient-stock.json', 'REJECTED, stock unchanged, no payment',
    o.reason === 'INSUFFICIENT_STOCK' && before === after && !(await payment('ORD-2003')),
    `order ${o.status} (${o.reason}), P500 stock ${before} -> ${after}`);

  await run('t04-blocked-customer.json');
  o = await order('ORD-2004');
  record('T4', 'Blocked customer', 't04-blocked-customer.json', 'REJECTED (CUSTOMER_BLOCKED), no payment',
    o.reason === 'CUSTOMER_BLOCKED' && !(await payment('ORD-2004')), `order ${o.status} (${o.reason})`);

  before = [await stock('P100'), await stock('P200')];
  await run('t05-multiple-products.json');
  o = await order('ORD-1001');
  after = [await stock('P100'), await stock('P200')];
  record('T5', 'Multiple products', 't05-multiple-products.json', '2 lines, subtotal $540, discount $54, delivery $15, total $501',
    o.status === 'CONFIRMED' && o.totalCents === 50100 && o.items?.length === 2 && after[0] === before[0] - 2 && after[1] === before[1] - 1,
    `${o.items?.length} lines, total ${money(o.totalCents)}, P100 ${before[0]}->${after[0]}, P200 ${before[1]}->${after[1]}`);

  await run('t06-temporary-payment-failure.json');
  o = await order('ORD-2006');
  p = await payment('ORD-2006');
  record('T6', 'Temporary payment failure', 't06-temporary-payment-failure.json', 'Retried, then CONFIRMED',
    o.status === 'CONFIRMED' && p?.attempts === 3, `charged on attempt ${p?.attempts}, order ${o.status}`);

  before = [await stock('P100'), await stock('P300')];
  r = await run('t07-permanent-payment-failure.json');
  o = await order('ORD-2007');
  p = await payment('ORD-2007');
  after = [await stock('P100'), await stock('P300')];
  record('T7', 'Permanent payment failure', 't07-permanent-payment-failure.json',
    'Run Failed (PaymentFailed), order REJECTED, stock restored, no charge',
    r.status === 'Failed' && o.status === 'REJECTED' && `${before}` === `${after}` && p?.status !== 'CHARGED',
    `run ${r.status}, order ${o.status} (${o.reason}), stock ${before} -> ${after}, payment ${p?.status}`);

  before = [await stock('P100'), await stock('P200')];
  const first = JSON.stringify(await order('ORD-1001'));
  r = await run('t05-multiple-products.json', 'again-');
  after = [await stock('P100'), await stock('P200')];
  const unchanged = JSON.stringify(await order('ORD-1001')) === first;
  record('T8', 'Duplicate submission', 't05-multiple-products.json (uploaded again)', 'Ignored: no second payment or deduction',
    r.actions.includes('Duplicate_ignored') && `${before}` === `${after}` && unchanged,
    `run took Duplicate_ignored: ${r.actions.includes('Duplicate_ignored')}, stock ${before} -> ${after}, record unchanged: ${unchanged}`);

  before = [await stock('P100'), await stock('P300')];
  await run('t09-inventory-update.json');
  after = [await stock('P100'), await stock('P300')];
  record('T9', 'Inventory update', 't09-inventory-update.json', 'P100 -3, P300 -5',
    after[0] === before[0] - 3 && after[1] === before[1] - 5, `P100 ${before[0]}->${after[0]}, P300 ${before[1]}->${after[1]}`);

  const old = await order('ORD-1001');
  const product = await db.get('products', 'P100');
  await db.upsert('products', { ...product, unitPriceCents: 99900 });
  const later = await order('ORD-1001');
  await db.upsert('products', { ...(await db.get('products', 'P100')), unitPriceCents: product.unitPriceCents });
  record('T10', 'Product price change', 'P100 price changed to $999 after T5', 'ORD-1001 amounts unchanged',
    later.totalCents === 50100 && JSON.stringify(old.items) === JSON.stringify(later.items),
    `total before ${money(old.totalCents)}, after price change ${money(later.totalCents)}`);

  await run('t12-notification-failure.json');
  o = await order('ORD-2012');
  p = await payment('ORD-2012');
  record('T12', 'Notification failure (extra)', 't12-notification-failure.json', 'Order stays CONFIRMED, notification FAILED, charged once',
    o.status === 'CONFIRMED' && o.notificationStatus === 'FAILED' && p?.status === 'CHARGED' && p.attempts === 1,
    `order ${o.status}, notification ${o.notificationStatus}, payment ${p?.status} (attempts ${p?.attempts})`);

  const a = await submit('t13a-last-unit.json');
  const b = await submit('t13b-last-unit.json');
  await cloud.waitForRun(a);
  await cloud.waitForRun(b);
  const statuses = [(await order('ORD-2013A')).status, (await order('ORD-2013B')).status].sort();
  const left = await stock('P400');
  record('T13', 'Two orders for the last unit (extra)', 't13a + t13b uploaded together', 'One CONFIRMED, one REJECTED, stock 0',
    `${statuses}` === 'CONFIRMED,REJECTED' && left === 0, `statuses ${statuses}, P400 stock ${left}`);

  console.log('\nT11: waiting for the Recurrence trigger to run by itself (can take about 5 minutes)...');
  const finished = (await db.query('orders', 'SELECT * FROM c')).filter((x) => x.processedAt);
  const last = finished.map((x) => x.processedAt).sort().at(-1);
  const report = await cloud.waitForReport(last);
  const ok = finished.filter((x) => x.status === 'CONFIRMED');
  const revenue = ok.reduce((sum, x) => sum + x.totalCents, 0);
  record('T11', 'Scheduled report', 'Logic Apps Recurrence trigger', 'Report blob matching the database',
    report?.totalProcessedOrders === finished.length && report.successfulOrders === ok.length && report.totalRevenueCents === revenue,
    report ? `total ${report.totalProcessedOrders}, successful ${report.successfulOrders}, rejected ${report.rejectedOrders}, revenue $${report.totalRevenue}` : 'no report appeared');

  return rows.sort((x, y) => Number(x[0].slice(1)) - Number(y[0].slice(1)));
}
