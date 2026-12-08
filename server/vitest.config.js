const { defineConfig } = require('vitest/config');

module.exports = defineConfig({
  test: {
    globals: true,
    environment: 'node',
    fileParallelism: false, // all test files share one test database
    testTimeout: 20000,
    hookTimeout: 30000,
    include: ['tests/**/*.test.js'],
  },
});
