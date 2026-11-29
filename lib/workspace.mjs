import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export function findProject(start) {
  let dir = fs.realpathSync(start);
  while (!fs.existsSync(path.join(dir, 'holz.config.json'))) {
    const parent = path.dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
  return dir;
}

// Screenshots can be large. Give each invocation a private cache with the same lifetime.
export function temporaryStorage() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'holz-session-'));
  const clean = () => fs.rmSync(root, {recursive:true, force:true});
  process.once('exit', clean);
  for (const [signal, code] of [['SIGINT',130], ['SIGTERM',143]]) {
    process.once(signal, () => process.exit(code));
  }
  return root;
}
