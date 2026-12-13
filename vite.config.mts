import { defineConfig } from 'vitest/config';
import { swPrecache } from './scripts/vite-sw-plugin.mts';

export default defineConfig({
  base: '/chss/',
  build: {
    target: 'es2022',
    sourcemap: false,
    assetsInlineLimit: 0,
  },
  plugins: [swPrecache()],
  test: {
    include: ['test/**/*.test.ts', 'src/**/*.test.ts'],
    environment: 'node',
  },
});
