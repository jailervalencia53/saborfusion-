import { defineConfig, devices } from '@playwright/test';
export default defineConfig({
  testDir: './e2e', workers: 1, timeout: 90000, reporter: 'list',
  use: {baseURL: 'http://127.0.0.1:5175', ...devices['Desktop Edge'], channel: 'msedge', viewport: {width: 390, height: 844}},
  webServer: {command: 'npm run dev', url: 'http://127.0.0.1:5175', reuseExistingServer: true},
});
