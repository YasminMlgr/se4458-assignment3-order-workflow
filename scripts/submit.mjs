// Usage: node scripts/submit.mjs orders/t05-multiple-products.json
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { connect } from './azure.mjs';

const path = process.argv[2];
if (!path) throw new Error('Give an order file, e.g. orders/t05-multiple-products.json');
const name = `${Date.now()}-${basename(path)}`;
const cloud = await connect();
await cloud.upload(name, readFileSync(path, 'utf8'));
console.log(`Uploaded incoming/${name} - open the order-processing Logic App "Run history" in the portal.`);
