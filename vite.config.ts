import { defineConfig } from 'vite-plus';

export default defineConfig({
  fmt: {
    singleQuote: true,
    trailingComma: 'all',
    printWidth: 100,
    ignorePatterns: [
      '**/dist/**',
      '**/generated/**',
      '**/routeTree.gen.ts',
      'packages/shared/design/fonts/**',
      // Kept as an app writes them.
      '**/public/samples/**',
      '**/flows/media/**',
      'pnpm-lock.yaml',
    ],
  },
  lint: {
    plugins: ['typescript', 'import'],
    options: { typeAware: true, typeCheck: true },
    ignorePatterns: ['**/dist/**', '**/generated/**', '**/routeTree.gen.ts'],
    rules: {
      'typescript/no-floating-promises': 'error',
      'typescript/consistent-type-imports': 'error',
      'import/no-cycle': 'error',
    },
  },
  test: {
    maxWorkers: 2,
    // The machines of GitHub stand still for some seconds at times. A test that takes 0.2 s failed so.
    testTimeout: 20_000,
    include: [
      'packages/*/*/src/**/*.test.{ts,tsx}',
      'packages/web/{core,ui,map}/**/*.test.{ts,tsx}',
      'services/*/src/**/*.test.ts',
      'apps/*/web/**/*.test.ts',
      'server/**/*.test.ts',
      'packages/shared/design/**/*.test.{ts,tsx}',
      'scripts/new-app/template/web/**/*.test.ts',
    ],
  },
});
