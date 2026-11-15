const { defineConfig } = require('eslint/config');
const expo = require('eslint-config-expo/flat');
module.exports = defineConfig([
  expo,
  { ignores: ['dist/**', 'dist-web/**', 'dist-android/**', 'distweb/**', 'web-build/**', 'test-results/**', 'playwright-report/**', 'coverage/**'] },
  { files: ['*.config.js'], languageOptions: { globals: { require: 'readonly', module: 'readonly' } } },
]);
