import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.js'],
    coverage: {
      provider: 'v8',
      include: ['src/**', 'build/**', 'admin/**/*.js'],
      exclude: ['build/cli.js', 'src/entry.js', 'admin/cli.js'],
      thresholds: { lines: 80, branches: 80, functions: 80, statements: 80 },
    },
  },
});
