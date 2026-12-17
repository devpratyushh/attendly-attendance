import { createHash } from 'node:crypto';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { resolve, relative } from 'node:path';

// Include all output chunks, including views the teacher has never visited.
export function offlineShell() {
  let outDir;
  return {
    name: 'attendly-offline-shell',
    apply: 'build',
    configResolved(config) { outDir = resolve(config.root, config.build.outDir); },
    async closeBundle() {
      const files = [];
      async function walk(dir) {
        for (const item of await readdir(dir, { withFileTypes: true })) {
          const path = resolve(dir, item.name);
          if (item.isDirectory()) await walk(path);
          else files.push(relative(outDir, path).replaceAll('\\', '/'));
        }
      }
      await walk(outDir);
      const assets = files.filter(file => file !== 'sw.js' && !file.endsWith('.map')).sort();
      const hash = createHash('sha256');
      for (const file of assets) hash.update(file).update(await readFile(resolve(outDir, file)));
      const source = await readFile(resolve(outDir, 'sw.js'), 'utf8');
      hash.update(source);
      await writeFile(resolve(outDir, 'sw.js'), source
        .replace('"__ATTENDLY_VERSION__"', JSON.stringify(hash.digest('hex').slice(0, 16)))
        .replace('/* __ATTENDLY_ASSETS__ */', assets.map(file => JSON.stringify('/' + file)).join(',')));
    },
  };
}
