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
      'design/fonts/**',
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
    include: [
      'packages/*/src/**/*.test.ts',
      'apps/*/src/**/*.test.ts',
      'server/**/*.test.ts',
      'design/**/*.test.{ts,tsx}',
      'scripts/new-app/template/src/**/*.test.ts',
    ],
  },
});
