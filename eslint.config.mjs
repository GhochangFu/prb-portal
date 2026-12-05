// ESLint flat config for the whole monorepo.
import js from '@eslint/js';
import prettier from 'eslint-config-prettier';
import globals from 'globals';
import tseslint from 'typescript-eslint';

// No dynamic SQL from user input (design §16): a template literal inside sql.raw(...) or
// x.raw(...) can carry user input into the SQL text, so it is forbidden.
const NO_RAW_TEMPLATE = [
  {
    selector: "CallExpression[callee.property.name='raw'] TemplateLiteral",
    message: 'No template literal in .raw(...): use parameters (design §16).',
  },
  {
    selector: "CallExpression[callee.name='raw'] TemplateLiteral",
    message: 'No template literal in raw(...): use parameters (design §16).',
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
      'no-restricted-syntax': ['error', ...NO_RAW_TEMPLATE],
      '@typescript-eslint/restrict-template-expressions': ['error', { allowNumber: true }],
    },
  },
  {
    // NestJS uses classes with decorators only, and empty module classes. NestJS declares its
    // option objects (for example NestApplicationOptions) as classes, not interfaces.
    files: ['apps/api/**/*.ts', 'apps/worker/**/*.ts'],
    rules: {
      '@typescript-eslint/no-extraneous-class': 'off',
      '@typescript-eslint/no-unsafe-class-instance-assignment': 'off',
    },
  },
  {
    files: ['**/*.mjs', '**/*.js'],
    ...tseslint.configs.disableTypeChecked,
  },
  prettier,
);
