import js from '@eslint/js';
import tseslint from 'typescript-eslint';

// `any` may only be allowed one line at a time, with a reason next to it: a file-wide
// `/* eslint-disable @typescript-eslint/no-explicit-any */` hides every `any` added later.
const noFileWideAny = {
  meta: { type: 'problem', schema: [] },
  create(context) {
    return {
      Program() {
        for (const c of context.sourceCode.getAllComments()) {
          if (/^\s*eslint-disable(?!-)/.test(c.value) && /no-explicit-any/.test(c.value)) {
            context.report({
              loc: c.loc,
              message: 'Do not turn off no-explicit-any for a whole file; type the values instead.',
            });
          }
        }
      },
    };
  },
};

export default tseslint.config(
  {
    ignores: [
      '**/dist/**',
      '**/node_modules/**',
      '**/coverage/**',
      '**/.svelte-kit/**',
      '**/storybook-static/**',
      'site/**',
      // git worktrees of other branches, each linted on its own
      '.claude/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    linterOptions: { reportUnusedDisableDirectives: 'error' },
    plugins: { local: { rules: { 'no-file-wide-any': noFileWideAny } } },
    rules: {
      'local/no-file-wide-any': 'error',
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
      '@typescript-eslint/no-non-null-assertion': 'off',
    },
  },
  {
    // Node scripts (packing checks, build helpers)
    files: ['scripts/**/*.mjs', 'packages/*/scripts/**/*.mjs'],
    languageOptions: { globals: { process: 'readonly', console: 'readonly', URL: 'readonly' } },
  },
  {
    files: ['**/test/**', 'apps/**'],
    rules: { '@typescript-eslint/no-explicit-any': 'off' },
  },
);
