import { readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { list } from './store.mjs';

export const bundledRules = JSON.parse(readFileSync(new URL('../data/rules.json', import.meta.url), 'utf8'));

export function isObserved(record) {
  return record.type === 'component' && record.status === 'observed' && record.id.startsWith('observed-');
}

export function effectiveRegistry(root, { projectRecords = root ? list(root) : [] } = {}) {
  const entries = new Map(bundledRules.map(record => [record.id, { record, origin: 'default' }]));
  for (const record of projectRecords) {
    // Old projects may still have copies of defaults in their record directory.
    if (!isDeepStrictEqual(record, entries.get(record.id)?.record)) {
      entries.set(record.id, { record, origin: 'project' });
    }
  }
  return [...entries.values()];
}
