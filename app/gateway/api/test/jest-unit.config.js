import e2e from './jest-e2e.config.js';

export default {
  ...e2e,
  rootDir: '..',
  testRegex: '(src|test)/.*\\.spec\\.ts$',
  testTimeout: 60000,
  setupFiles: ['<rootDir>/test/setup/load-env.ts'],
  setupFilesAfterEnv: ['<rootDir>/test/setup/preload-nest.ts'],
};
