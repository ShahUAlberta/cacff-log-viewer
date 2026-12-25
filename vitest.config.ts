import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    // The memory check has its own config and its own command: npm run test:memory
    exclude: ['tests/memory/**', 'node_modules/**'],
    environment: 'node',
    env: { TZ: 'UTC' },
  },
});
