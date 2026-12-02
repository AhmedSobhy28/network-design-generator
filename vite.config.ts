/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// base is the GitHub Pages sub-path of this repository.
export default defineConfig({
  base: '/network-design-generator/',
  plugins: [react()],
  test: { include: ['tests/**/*.test.ts'], environment: 'node' },
});
