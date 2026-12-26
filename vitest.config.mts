import { availableParallelism } from 'node:os'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  resolve: {
    tsconfigPaths: true,
  },
  test: {
    // Payload suites start additional Node processes for migration and recovery checks.
    maxWorkers: availableParallelism() > 5 ? 5 : undefined,
    setupFiles: ['./vitest.setup.ts'],
    projects: [
      {
        test: {
          name: 'node',
          include: ['tests/int/**/*.int.spec.ts', 'tests/unit/**/*.spec.ts'],
        },
      },
      {
        test: {
          name: 'dom',
          environment: 'jsdom',
          include: ['tests/unit/**/*.spec.tsx'],
        },
      },
    ],
  },
})
