import path from 'node:path';
import { mkdir, realpath } from 'node:fs/promises';

export async function evidenceDirectory(storageRoot, kind) {
  await mkdir(storageRoot, { recursive: true });
  let current = await realpath(storageRoot);
  for (const part of ['.holz', 'cache', kind]) {
    current = path.join(current, part);
    await mkdir(current, { recursive: true });
    if (await realpath(current) !== current) throw new Error('Expected storage-local cache directory');
  }
  return current;
}
