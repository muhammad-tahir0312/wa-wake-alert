import js from '@eslint/js';
import globals from 'globals';

// Security-oriented rules shared by all extension code. These back up the
// "no network, no eval, no innerHTML" promises made in the README.
const securityRules = {
  'no-eval': 'error',
  'no-implied-eval': 'error',
  'no-new-func': 'error',
  'no-script-url': 'error',
  'no-restricted-globals': [
    'error',
    { name: 'fetch', message: 'The extension must not make network requests.' },
    { name: 'XMLHttpRequest', message: 'The extension must not make network requests.' },
    { name: 'WebSocket', message: 'The extension must not make network requests.' },
    { name: 'EventSource', message: 'The extension must not make network requests.' },
  ],
  'no-restricted-properties': [
    'error',
    { property: 'innerHTML', message: 'Use textContent / DOM APIs instead.' },
    { property: 'outerHTML', message: 'Use textContent / DOM APIs instead.' },
    { property: 'insertAdjacentHTML', message: 'Use DOM APIs instead.' },
    { property: 'sendBeacon', message: 'The extension must not make network requests.' },
    { object: 'document', property: 'write', message: 'Use DOM APIs instead.' },
  ],
};

export default [
  { ignores: ['node_modules/', 'dist/', 'coverage/'] },
  js.configs.recommended,
  {
    files: ['extension/**/*.js'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      globals: { ...globals.browser, ...globals.webextensions },
    },
    rules: {
      ...securityRules,
      'no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
    },
  },
  {
    // Content scripts are classic scripts (static content scripts cannot be
    // ES modules). They share one namespace object: globalThis.WAWA.
    files: ['extension/content/**/*.js'],
    languageOptions: { sourceType: 'script' },
  },
  {
    files: ['tests/**/*.js', 'scripts/**/*.mjs', 'eslint.config.js', 'vitest.config.js'],
    languageOptions: {
      ecmaVersion: 2024,
      sourceType: 'module',
      globals: { ...globals.node, ...globals.browser, ...globals.vitest },
    },
    rules: { 'no-unused-vars': ['error', { argsIgnorePattern: '^_' }] },
  },
];
