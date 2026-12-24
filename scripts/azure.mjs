// Connects the scripts to the DEPLOYED resources using the Azure CLI (already signed in inside Cloud Shell).
import { execFileSync } from 'node:child_process';
import { cosmosStore, blobFiles } from '../src/lib/db.mjs';

const RG = process.env.RG ?? 'rg-order';
const az = (...args) => JSON.parse(execFileSync('az', [...args, '-o', 'json'], { encoding: 'utf8', maxBuffer: 2e7 }) || 'null');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function connect() {
  const out = az('deployment', 'group', 'show', '-g', RG, '-n', 'main', '--query', 'properties.outputs');
  const storageName = out.storageName.value;
  const cosmosName = out.cosmosName.value;
  const storageConnection = az('storage', 'account', 'show-connection-string', '-g', RG, '-n', storageName).connectionString;
  const cosmosConnection = az('cosmosdb', 'keys', 'list', '-g', RG, '-n', cosmosName, '--type', 'connection-strings')
    .connectionStrings[0].connectionString;
  const db = cosmosStore(cosmosConnection);
  const files = blobFiles(storageConnection);

  const subscription = az('account', 'show').id;
  const base = `https://management.azure.com/subscriptions/${subscription}/resourceGroups/${RG}/providers/Microsoft.Logic/workflows/order-processing`;
  const get = (url) => az('rest', '--method', 'get', '--url', url);
  const listAll = (url) => {
    const items = [];
    while (url) {
      const page = get(url);
      items.push(...page.value);
      url = page.nextLink;
    }
    return items;
  };
  const fileOfRun = new Map(); // run name -> uploaded file name

  async function waitForRun(name, timeoutSeconds = 300) {
    const deadline = Date.now() + timeoutSeconds * 1000;
    while (Date.now() < deadline) {
      for (const run of get(`${base}/runs?api-version=2019-05-01&$top=30`).value) {
        if (!fileOfRun.has(run.name)) {
          const actions = listAll(`${base}/runs/${run.name}/actions?api-version=2019-05-01`);
          const file = actions.find((a) => a.name === 'Order_file');
          const link = file?.properties.outputsLink?.uri;
          if (link) fileOfRun.set(run.name, await (await fetch(link)).json());
          else if (run.properties.status !== 'Running') fileOfRun.set(run.name, null);
        }
        if (fileOfRun.get(run.name) === name && run.properties.status !== 'Running') {
          const actions = listAll(`${base}/runs/${run.name}/actions?api-version=2019-05-01`);
          return {
            status: run.properties.status,
            actions: actions.filter((a) => a.properties.status !== 'Skipped').map((a) => a.name),
          };
        }
      }
      await sleep(5000);
    }
    throw new Error(`No finished run for ${name}. Check the Event Grid subscription and the deadletter container.`);
  }

  /** Newest report written by the Recurrence trigger whose period ends after `after`. */
  async function waitForReport(after, timeoutSeconds = 660) {
    const deadline = Date.now() + timeoutSeconds * 1000;
    while (Date.now() < deadline) {
      const names = await files.list('reports');
      if (names.length) {
        const report = JSON.parse(await files.read('reports', names.sort().at(-1)));
        if (report.periodEnd > after) return report;
      }
      await sleep(15000);
    }
    return null;
  }

  return { db, upload: (name, text) => files.write('incoming', name, text), waitForRun, waitForReport };
}
