/// <reference types="vitest/config" />
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // В mupdf.js есть await верхнего уровня и собственный файл .wasm, поэтому исключаем библиотеку из
  // предварительной сборки.
  optimizeDeps: { exclude: ['mupdf'] },
  worker: { format: 'es' },
  build: { target: 'esnext' },
  server: {
    proxy: { '/api': { target: 'http://localhost:8000', ws: true } },
  },
  test: { environment: 'node', globals: true, include: ['src/**/*.test.ts'] },
})
