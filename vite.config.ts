import { defineConfig } from 'vite-plus';

export default defineConfig({
  fmt: {
    singleQuote: true,
    trailingComma: 'all',
    printWidth: 100,
    ignorePatterns: ['**/dist/**', 'pnpm-lock.yaml'],
  },
  lint: {
    plugins: ['typescript', 'import'],
    jsPlugins: ['./tooling/lint/tupa.js'],
    options: { typeAware: true, typeCheck: true },
    ignorePatterns: ['**/dist/**'],
    rules: {
      'typescript/no-floating-promises': 'error',
      'typescript/consistent-type-imports': 'error',
      'import/no-cycle': 'error',
      'tupa/no-color-literal': 'error',
      'tupa/no-raw-style-number': 'error',
    },
    overrides: [
      {
        files: ['packages/tokens/**', 'tooling/**', '**/*.test.ts'],
        rules: { 'tupa/no-color-literal': 'off', 'tupa/no-raw-style-number': 'off' },
      },
    ],
  },
  test: {
    maxWorkers: 2,
    include: ['packages/*/src/**/*.test.ts', 'server/**/*.test.ts', 'tooling/**/*.test.ts'],
  },
});
