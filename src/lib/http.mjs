// Turns a handler result or error into an HTTP answer the workflow can act on.
import { log } from './db.mjs';

export async function toResponse(handler, input) {
  try {
    return { status: 200, jsonBody: await handler(input) };
  } catch (error) {
    log('function failed', { error: error.name, detail: error.message });
    return { status: error.status ?? 500, jsonBody: { error: error.name, message: error.message } };
  }
}
