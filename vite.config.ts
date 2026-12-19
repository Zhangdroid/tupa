import { defineConfig } from 'vite-plus';

export default defineConfig({
  fmt: {
    singleQuote: true,
    trailingComma: 'all',
    printWidth: 100,
    ignorePatterns: [
      '**/ios/**',
      '**/android/**',
      '**/.expo/**',
      '**/dist/**',
      'pnpm-lock.yaml',
      // Generated, one record per line to keep diffs readable.
      'packages/core/src/aviation/*.json',
      // Copied verbatim from github.com/bilalgursen/liquid-glass.
      'apps/web/src/components/liquid-glass/**',
    ],
  },
  lint: {
    plugins: ['typescript', 'react', 'import'],
    jsPlugins: ['./tooling/lint/tupa.js'],
    options: {
      typeAware: true,
      typeCheck: true,
    },
    ignorePatterns: [
      '**/ios/**',
      '**/android/**',
      '**/.expo/**',
      '**/dist/**',
      // Copied verbatim from github.com/bilalgursen/liquid-glass.
      'apps/web/src/components/liquid-glass/**',
    ],
    rules: {
      'react/rules-of-hooks': 'error',
      'react/exhaustive-deps': 'error',
      'typescript/no-floating-promises': 'error',
      'typescript/consistent-type-imports': 'error',
      'import/no-cycle': 'error',
      'tupa/no-color-literal': 'error',
      'tupa/no-raw-style-number': 'error',
    },
    overrides: [
      {
        // Tokens are where raw values live; tests, lint tooling, native app
        // config (splash colors) and the icon drawings quote them.
        files: [
          'packages/tokens/**',
          'tooling/**',
          '**/*.test.ts',
          'apps/*/app.config.ts',
          'apps/*/assets/icon-src/**',
        ],
        rules: {
          'tupa/no-color-literal': 'off',
          'tupa/no-raw-style-number': 'off',
        },
      },
    ],
  },
  test: {
    include: ['packages/*/src/**/*.test.ts', 'apps/*/src/**/*.test.ts', 'tooling/**/*.test.ts'],
  },
});
