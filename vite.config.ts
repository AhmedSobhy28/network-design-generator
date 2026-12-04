/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// GitHub Pages serves this repository under /network-design-generator/.
// Vercel (which sets VERCEL=1 while building) serves it from the site root.
const onVercel = Boolean((globalThis as { process?: { env?: Record<string, string> } }).process?.env?.VERCEL);

export default defineConfig({
  base: onVercel ? '/' : '/network-design-generator/',
  plugins: [react(), tailwindcss()],
  test: { include: ['tests/**/*.test.ts'], environment: 'node' },
});
