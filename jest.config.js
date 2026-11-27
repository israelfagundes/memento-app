/** @type {import('jest').Config} */
module.exports = {
  preset: 'jest-expo',
  testEnvironment: 'node',
  globalSetup: '<rootDir>/test/globalSetup.js',
  testMatch: ['<rootDir>/src/**/*.test.ts'],
  moduleNameMapper: {
    '^expo-crypto$': '<rootDir>/test/expoCryptoShim.js',
    '^@/(.*)$': '<rootDir>/src/$1',
  },
};
