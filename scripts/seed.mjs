// Loads sample customers and products and removes old orders/payments, so tests are repeatable.
import { readFileSync } from 'node:fs';
import { PRODUCT_PK } from '../src/lib/db.mjs';

const data = JSON.parse(readFileSync(new URL('../seed/seed-data.json', import.meta.url)));

export async function seed(db) {
  for (const name of ['orders', 'payments']) {
    for (const doc of await db.query(name, 'SELECT * FROM c')) await db.remove(name, doc.id);
  }
  for (const doc of await db.query('products', 'SELECT * FROM c')) await db.remove('products', doc.id);
  for (const c of data.customers) await db.upsert('customers', { id: c.customerId, ...c });
  for (const p of data.products) await db.upsert('products', { id: p.productId, pk: PRODUCT_PK, ...p });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { connect } = await import('./azure.mjs');
  await seed((await connect()).db);
  console.log(`Seeded ${data.customers.length} customers and ${data.products.length} products.`);
}
