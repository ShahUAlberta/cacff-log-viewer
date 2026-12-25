import { defineConfig } from 'vitest/config';

// The memory check runs on its own, so its numbers are not mixed with other tests.
export default defineConfig({
  test: {
    include: ['tests/memory/**/*.test.ts'],
    environment: 'node',
    pool: 'forks',
    execArgv: ['--expose-gc'],
    testTimeout: 300_000,
    // Print the measured numbers even when the test passes.
    disableConsoleIntercept: true,
    env: { TZ: 'UTC' },
  },
});
