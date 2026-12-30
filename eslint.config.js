import js from '@eslint/js';
import vitest from '@vitest/eslint-plugin';
import eslintConfigPrettier from 'eslint-config-prettier';
import playwright from 'eslint-plugin-playwright';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';
import globals from 'globals';
import tseslint from 'typescript-eslint';

const NO_PROCESS_ENV = [
  'error',
  {
    object: 'process',
    property: 'env',
    message: 'Read environment variables only in apps/api/src/core/config.ts.',
  },
];

const NODE_BUILTINS = [
  'node:*',
  'fs',
  'fs/promises',
  'path',
  'crypto',
  'http',
  'https',
  'net',
  'os',
  'child_process',
  'stream',
  'url',
  'util',
  'events',
  'buffer',
];

function crossModuleDeepImportPatterns() {
  const modules = [
    'auth',
    'resumes',
    'preferences',
    'jobs',
    'applications',
    'matching',
    'ingestion',
  ];
  return modules.map((mod) => ({
    group: [
      `../${mod}/*`,
      `!../${mod}/index.js`,
      `**/modules/${mod}/*`,
      `!**/modules/${mod}/index.js`,
    ],
    message: `Import ${mod} only via its public index.js entry point.`,
  }));
}

export default tseslint.config(
  {
    ignores: [
      '**/dist/**',
      '**/node_modules/**',
      '**/coverage/**',
      '**/playwright-report/**',
      '**/test-results/**',
      'data/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
    },
    rules: {
      'no-restricted-properties': NO_PROCESS_ENV,
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
    },
  },
  {
    files: ['scripts/**/*.mjs', '*.config.{js,mjs,ts}'],
    languageOptions: {
      globals: globals.node,
    },
    rules: {
      'no-restricted-properties': 'off',
    },
  },
  {
    files: ['packages/contracts/src/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: [
                ...NODE_BUILTINS,
                'pg',
                'express',
                '@shortlist/api',
                '@shortlist/web',
                '../../*',
              ],
              message: 'packages/contracts must remain zero-I/O and browser-safe.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['apps/api/**/*.ts'],
    languageOptions: {
      globals: globals.node,
    },
  },
  {
    files: ['apps/api/src/core/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['../modules/*', '../modules/**', '**/modules/**'],
              message: 'apps/api/src/core must not import from modules.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['apps/api/src/modules/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: crossModuleDeepImportPatterns(),
        },
      ],
    },
  },
  {
    files: ['apps/api/src/modules/auth/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            ...crossModuleDeepImportPatterns(),
            {
              group: [
                '../resumes/*',
                '../preferences/*',
                '../jobs/*',
                '../applications/*',
                '../matching/*',
                '../ingestion/*',
                '**/modules/resumes/**',
                '**/modules/preferences/**',
                '**/modules/jobs/**',
                '**/modules/applications/**',
                '**/modules/matching/**',
                '**/modules/ingestion/**',
              ],
              message: 'auth module must not depend on other feature modules.',
            },
          ],
        },
      ],
    },
  },
  {
    files: [
      'apps/api/src/modules/resumes/**/*.ts',
      'apps/api/src/modules/preferences/**/*.ts',
      'apps/api/src/modules/jobs/**/*.ts',
      'apps/api/src/modules/applications/**/*.ts',
    ],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            ...crossModuleDeepImportPatterns(),
            {
              group: [
                '../matching/*',
                '../ingestion/*',
                '**/modules/matching/**',
                '**/modules/ingestion/**',
              ],
              message: 'Lower modules must not import matching or ingestion.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['apps/api/src/modules/matching/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            ...crossModuleDeepImportPatterns(),
            {
              group: ['../ingestion/*', '**/modules/ingestion/**'],
              message: 'matching module must not import ingestion.',
            },
          ],
        },
      ],
    },
  },
  {
    files: [
      'apps/api/src/core/config.ts',
      'apps/api/src/cli/smoke-live.ts',
      'apps/api/tests/**/*.ts',
      'apps/api/*.config.ts',
      'packages/contracts/*.config.ts',
      'apps/web/*.config.ts',
      'tests/e2e/**/*.ts',
      '**/*.test.{ts,tsx}',
      '**/*.integration.test.{ts,tsx}',
    ],
    rules: {
      'no-restricted-properties': 'off',
    },
  },
  {
    files: ['apps/web/src/**/*.{ts,tsx}'],
    languageOptions: {
      globals: globals.browser,
    },
    plugins: {
      'react-hooks': reactHooks,
      'react-refresh': reactRefresh,
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      'react-refresh/only-export-components': ['warn', { allowConstantExport: true }],
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: [...NODE_BUILTINS, 'pg', 'express', '@shortlist/api', 'apps/api/**'],
              message: 'apps/web must not import server-only or Node modules.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['**/*.{test,integration.test}.{ts,tsx}'],
    plugins: {
      vitest,
    },
    rules: {
      ...vitest.configs.recommended.rules,
    },
  },
  {
    files: ['tests/e2e/**/*.spec.ts'],
    ...playwright.configs['flat/recommended'],
  },
  eslintConfigPrettier,
);
