// Registers every function as an HTTP endpoint that only the workflows can call (function key).
import { app } from '@azure/functions';
import { handlers } from './handlers.mjs';
import { toResponse } from '../lib/http.mjs';

for (const [name, handler] of Object.entries(handlers)) {
  app.http(name, {
    methods: ['POST'],
    authLevel: 'function',
    handler: async (request) => toResponse(handler, await request.json()),
  });
}
