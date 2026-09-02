module.exports = {
  root: true,
  env: {
    browser: true,
    es2022: true,
    node: true,
  },
  extends: [
    'eslint:recommended',
    'plugin:react/recommended',
    'plugin:react-hooks/recommended',
  ],
  parserOptions: {
    ecmaVersion: 'latest',
    sourceType: 'module',
    ecmaFeatures: { jsx: true },
  },
  settings: {
    react: { version: 'detect' },
  },
  ignorePatterns: [
    'dist/',
    'node_modules/',
    'vite.config.js.timestamp-*.mjs',
  ],
  overrides: [
    {
      files: ['public/firebase-messaging-sw.js'],
      env: { serviceworker: true },
      globals: { firebase: 'readonly' },
    },
  ],
  rules: {
    'react/react-in-jsx-scope': 'off',
    'react/prop-types': 'off',
    'no-console': 'off',
  },
};
