import { defineConfig } from 'vitest/config';
import { botsPlugin } from './scripts/vite-bots-plugin.mts';
import { swPrecache } from './scripts/vite-sw-plugin.mts';

export default defineConfig({
  base: '/chss/',
  build: {
    target: 'es2022',
    sourcemap: false,
    assetsInlineLimit: 0,
  },
  plugins: [botsPlugin(), swPrecache()],
  test: {
    include: ['test/**/*.test.ts', 'src/**/*.test.ts'],
    environment: 'node',
  },
});
