// Narrow lint (4 Dec 2026, bug-sweep decision in issue #21): only promises that fail without anyone noticing.
// The unused-code checks are TypeScript flags in tsconfig.json. Run with `npm run lint`.
import tseslint from 'typescript-eslint';

export default tseslint.config({
  files: ['src/**/*.ts'],
  languageOptions: { parser: tseslint.parser, parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname } },
  plugins: { '@typescript-eslint': tseslint.plugin },
  rules: {
    '@typescript-eslint/no-floating-promises': 'error',
    // An async click handler is allowed: its failure reaches the Run Log and the warning box through src/log.ts.
    // What stays an error is a promise used as a yes/no test or spread, which is always a bug.
    '@typescript-eslint/no-misused-promises': ['error', { checksVoidReturn: false }],
  },
});
