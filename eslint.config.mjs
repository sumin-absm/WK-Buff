// @ts-check

import eslint from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config({
  files: ['**/*.ts'],
  extends: [
    eslint.configs.recommended,
    tseslint.configs.recommended,
  ],
  rules: {
    '@typescript-eslint/no-explicit-any': 'off',
    'no-constant-condition': 'off',
    '@typescript-eslint/no-unused-vars': 'off',
    'no-empty': 'off',
    '@typescript-eslint/no-require-imports': 'off',
  },
  ignores: [
    "out/*",
    "electron.vite.config.js",
    "gameData/*",
  ],
});

// vim: ts=2 sts=2 sw=2 et
