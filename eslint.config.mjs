// @ts-check
import eslint from '@eslint/js';
import eslintPluginPrettierRecommended from 'eslint-plugin-prettier/recommended';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: ['eslint.config.mjs'],
  },
  eslint.configs.recommended,
  ...tseslint.configs.recommendedTypeChecked,
  eslintPluginPrettierRecommended,
  {
    languageOptions: {
      globals: {
        ...globals.node,
        ...globals.jest,
      },
      sourceType: 'commonjs',
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },
  {
    rules: {
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/no-floating-promises': 'warn',
      '@typescript-eslint/no-unsafe-argument': 'warn',
      "prettier/prettier": ["error", { endOfLine: "auto" }],
    },
  },
  {
    files: ['src/**/domain/**/*.ts'],
    rules: {
      'no-restricted-imports': ['error', {
        patterns: [
          { group: ['@nestjs/*', 'pg', 'express', 'jose', 'class-validator'], message: 'Le domaine ne dépend d’aucun framework ni stockage.' },
          { group: ['**/application/**', '**/infrastructure/**', '**/interface/**', '**/shared/**'], message: 'Le domaine ne dépend d’aucune autre couche.' },
        ],
      }],
    },
  },
  {
    files: ['src/**/application/**/*.ts'],
    rules: {
      'no-restricted-imports': ['error', {
        patterns: [
          { group: ['@nestjs/*', 'pg', 'express', 'jose'], message: 'Les cas d’usage ne dépendent pas du framework ni du stockage.' },
          { group: ['**/infrastructure/**', '**/interface/**'], message: 'Les cas d’usage ne dépendent que de ports.' },
        ],
      }],
    },
  },
  {
    files: ['src/cycles/**/*.ts'],
    ignores: ['src/cycles/cycles.module.ts'],
    rules: {
      '@typescript-eslint/no-restricted-imports': ['error', {
        patterns: [{ group: ['**/payments/**'], message: 'cycles accède aux paiements via le port CyclePayments.' }],
      }],
    },
  },
  {
    files: ['src/payments/**/*.ts'],
    rules: {
      '@typescript-eslint/no-restricted-imports': ['error', {
        patterns: [{
          group: ['**/cycles/domain/**', '**/cycles/infrastructure/**', '**/cycles/interface/**', '**/cycles/cycles.module'],
          message: 'payments ne connaît de cycles que ses ports publics (cycles/application/ports).',
        }],
      }],
    },
  },
);
