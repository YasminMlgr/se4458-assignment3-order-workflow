// Data access. The functions use only this small interface, so tests can swap in an in-memory store.
import { CosmosClient } from '@azure/cosmos';
import { BlobServiceClient } from '@azure/storage-blob';

export const PRODUCT_PK = 'PRODUCT'; // all products share one partition, so stock updates are one transaction

export function cosmosStore(connectionString, databaseName = 'shop') {
  const database = new CosmosClient(connectionString).database(databaseName);
  const container = (name) => database.container(name);
  const partition = (name, id) => (name === 'products' ? PRODUCT_PK : id);
  return {
    async get(name, id) {
      const { resource } = await container(name).item(id, partition(name, id)).read();
      return resource ?? null;
    },
    /** Returns false if a document with this id already exists. */
    async create(name, doc) {
      try {
        await container(name).items.create(doc);
        return true;
      } catch (error) {
        if (error.code === 409) return false;
        throw error;
      }
    },
    async upsert(name, doc) {
      await container(name).items.upsert(doc);
    },
    async remove(name, id) {
      await container(name).item(id, partition(name, id)).delete();
    },
    /** Replace only if nobody changed the document since it was read. */
    async replace(name, doc) {
      await container(name).item(doc.id, partition(name, doc.id)).replace(doc, {
        accessCondition: { type: 'IfMatch', condition: doc._etag },
      });
    },
    async query(name, query, parameters = []) {
      const { resources } = await container(name).items.query({ query, parameters }).fetchAll();
      return resources;
    },
    async ordersProcessedBetween(start, end) {
      return this.query('orders', 'SELECT * FROM c WHERE c.processedAt >= @a AND c.processedAt < @b', [
        { name: '@a', value: start }, { name: '@b', value: end },
      ]);
    },
    /**
     * All-or-nothing write inside the products partition.
     * Returns 'OK', 'EXISTS' (the created id is taken) or 'CHANGED' (a document was modified meanwhile).
     */
    async productBatch({ create, replace }) {
      const operations = [
        ...(create ? [{ operationType: 'Create', resourceBody: create }] : []),
        ...replace.map((doc) => ({ operationType: 'Replace', id: doc.id, resourceBody: doc, ifMatch: doc._etag })),
      ];
      const response = await container('products').items.batch(operations, PRODUCT_PK);
      const codes = (response.result ?? []).map((r) => r.statusCode);
      if (codes.length && codes.every((c) => c < 300)) return 'OK';
      if (codes.includes(409)) return 'EXISTS';
      if (codes.includes(412)) return 'CHANGED';
      throw new Error(`Cosmos batch failed: ${response.code} ${codes.join(',')}`);
    },
  };
}

export function blobFiles(connectionString) {
  const service = BlobServiceClient.fromConnectionString(connectionString);
  const blob = (containerName, name) => service.getContainerClient(containerName).getBlockBlobClient(name);
  return {
    async list(containerName) {
      const names = [];
      for await (const item of service.getContainerClient(containerName).listBlobsFlat()) names.push(item.name);
      return names;
    },
    async read(containerName, name) {
      return (await blob(containerName, name).downloadToBuffer()).toString('utf8');
    },
    async write(containerName, name, text) {
      await blob(containerName, name).upload(text, Buffer.byteLength(text), {
        blobHTTPHeaders: { blobContentType: 'application/json' },
      });
    },
  };
}

let store;
let files;
export const db = () => (store ??= cosmosStore(process.env.COSMOS_CONNECTION));
export const blobs = () => (files ??= blobFiles(process.env.STORAGE_CONNECTION));
export function useForTests(fakeStore, fakeFiles) {
  store = fakeStore;
  files = fakeFiles;
}

export function log(message, data = {}) {
  console.log(JSON.stringify({ message, ...data }));
}
