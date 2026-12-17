const { defineConfig, devices } = require('@playwright/test')
module.exports=defineConfig({
  testDir:'./e2e', testMatch:'board-studio-real-http.spec.cjs', workers:1, timeout:120000, retries:0, reporter:'list',
  use:{...devices['Desktop Chrome'], baseURL:'http://127.0.0.1:4173', serviceWorkers:'block',
    ...(process.env.STUDIO_CHROMIUM_EXECUTABLE ? {launchOptions:{
      executablePath:process.env.STUDIO_CHROMIUM_EXECUTABLE,
      args:['--no-sandbox','--disable-dev-shm-usage','--single-process','--no-zygote','--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-proxy-server']
    }} : {})
  },
  webServer:{command:'node tests/support/reference-static-server.cjs',url:'http://127.0.0.1:4173',reuseExistingServer:false,timeout:30000}
})
