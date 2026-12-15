import js from '@eslint/js';
import globals from 'globals';

export default [
  { ignores: ['dist/', 'coverage/', '.planning/', '.wrangler/', '.netlify/'] },
  js.configs.recommended,
  {
    files: ['src/**/*.js', 'admin/app.js', 'admin/model.js'],
    languageOptions: { globals: globals.browser },
  },
  {
    files: ['build/**/*.js', 'admin/server.js', 'admin/cli.js', 'test/**/*.js', '*.config.js'],
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
  },
];
