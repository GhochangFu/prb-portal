// ESLint flat config for the whole monorepo.
import js from '@eslint/js';
import prettier from 'eslint-config-prettier';
import globals from 'globals';
import tseslint from 'typescript-eslint';

// No dynamic SQL from user input (design §16): the SQL text of raw(), query() and unsafe() must be
// one string literal. Values go in as parameters. A template literal, a concatenation or a
// variable can carry user input into the SQL text, so they are forbidden.
const SQL_CALL = '/^(raw|query|unsafe)$/';
const NO_DYNAMIC_SQL = [
  {
    selector: `CallExpression[callee.property.name=${SQL_CALL}][arguments.0.type!='Literal']`,
    message:
      'The SQL text of .raw/.query/.unsafe must be a string literal: use parameters (design §16).',
  },
  {
    selector: `CallExpression[callee.name=${SQL_CALL}][arguments.0.type!='Literal']`,
    message:
      'The SQL text of raw/query/unsafe must be a string literal: use parameters (design §16).',
  },
];

export default tseslint.config(
  {
    ignores: [
      '**/node_modules/**',
      '**/dist/**',
      '**/.next/**',
      '**/coverage/**',
      '**/reports/**',
      '**/next-env.d.ts',
      // The build copies pdf.js there (R1-153).
      'apps/portal/public/**',
      'docs/**',
      '.claude/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.strictTypeChecked,
  {
    languageOptions: {
      globals: { ...globals.node },
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      'no-restricted-syntax': ['error', ...NO_DYNAMIC_SQL],
      '@typescript-eslint/restrict-template-expressions': ['error', { allowNumber: true }],
    },
  },
  {
    // The migration runner runs the SQL text of a migration file of this repository (not input
    // from a user). This is the only file without the rule. TC-R1-02-60 checks that.
    files: ['packages/db/src/migration-sql.ts'],
    rules: { 'no-restricted-syntax': 'off' },
  },
  {
    // NestJS uses classes with decorators only, and empty module classes. NestJS declares its
    // option objects (for example NestApplicationOptions) as classes, not interfaces.
    files: ['apps/api/**/*.ts', 'apps/otp/**/*.ts', 'apps/worker/**/*.ts'],
    rules: {
      '@typescript-eslint/no-extraneous-class': 'off',
      '@typescript-eslint/no-unsafe-class-instance-assignment': 'off',
    },
  },
  {
    // Playwright reads the names of the fixtures that a fixture needs from the object pattern of
    // its first parameter. A fixture that needs no other fixture has the pattern {}.
    files: ['apps/*/e2e/**/*.ts'],
    rules: { 'no-empty-pattern': ['error', { allowObjectPatternsAsParameters: true }] },
  },
  {
    files: ['**/*.mjs', '**/*.js'],
    ...tseslint.configs.disableTypeChecked,
  },
  prettier,
);
