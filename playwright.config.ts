import { defineConfig } from '@playwright/test';

// Starts the built site (npm run build first) and tests it in a real browser.
export default defineConfig({
  testDir: 'e2e',
  timeout: 60_000,
  retries: 1,
  reporter: 'list',
  use: { baseURL: 'http://127.0.0.1:4173' },
  webServer: {
    command: 'npx vite preview --host 127.0.0.1 --port 4173 --strictPort --bypass-lock',
    url: 'http://127.0.0.1:4173/network-design-generator/',
    reuseExistingServer: !process.env.CI,
  },
});
