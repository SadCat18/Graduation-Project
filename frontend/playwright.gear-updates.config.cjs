const { defineConfig, devices } = require('@playwright/test')

module.exports = defineConfig({
  testDir: './e2e',
  testMatch: '**/gear-admin-workflow.spec.cjs',
  fullyParallel: true,
  reporter: 'list',
  use: {
    ...devices['Desktop Chrome'],
    baseURL: 'http://127.0.0.1:4195',
    ...(process.env.GEAR_CHROMIUM_EXECUTABLE ? {
      launchOptions: { executablePath: process.env.GEAR_CHROMIUM_EXECUTABLE,
        args: ['--single-process', '--no-zygote', '--no-proxy-server',
          '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost'] }
    } : {})
  },
  webServer: {
    command: 'node node_modules/@vue/cli-service/bin/vue-cli-service.js serve --host 127.0.0.1 --port 4195',
    url: 'http://127.0.0.1:4195',
    reuseExistingServer: false,
    timeout: 120000
  }
})
