import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

/**
 * Writes dist/sw.js after each build from src/sw-template.js, filling in every
 * built file and a version hash of their contents. Any change to the app
 * changes sw.js, which is how installed copies notice a new version.
 */
function serviceWorker(): Plugin {
  let outDir = 'dist';
  return {
    name: 'wallet-service-worker',
    apply: 'build',
    configResolved(config) {
      outDir = config.build.outDir;
    },
    closeBundle() {
      const walk = (dir: string): string[] =>
        readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]));
      const files = walk(outDir).filter((f) => !f.endsWith('sw.js') && !f.endsWith('.DS_Store'));
      const hash = createHash('sha256');
      for (const f of files.sort()) hash.update(f).update(readFileSync(f));
      const assets = files.map((f) => `./${relative(outDir, f).split('\\').join('/')}`);
      const sw = readFileSync('src/sw-template.js', 'utf8')
        .replace("'__VERSION__'", JSON.stringify(hash.digest('hex').slice(0, 12)))
        .replace('[/* __ASSETS__ */]', JSON.stringify(['./', ...assets]));
      writeFileSync(join(outDir, 'sw.js'), sw);
    },
  };
}

export default defineConfig({
  plugins: [react(), serviceWorker()],
  // Relative paths let the same build run from any folder, such as a GitHub Pages sub-path.
  base: './',
  server: { port: 5173 },
});
