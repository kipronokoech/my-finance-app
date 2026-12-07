import { defineConfig } from 'vitest/config';

/** Runs only the real-statement check; started by `npm run check:statement`. */
export default defineConfig({ test: { include: ['scripts/statement.check.ts'], environment: 'node', testTimeout: 120000 } });
