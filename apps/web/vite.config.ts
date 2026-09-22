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
  // Загружаем модуль подписания (pkijs и node-forge, около 160 КБ после gzip) только при открытии
  // этого режима. Начальный пакет укладывается в лимит с запасом.
  build: { target: 'esnext', chunkSizeWarningLimit: 800 },
  server: {
    proxy: { '/api': { target: 'http://localhost:8000', ws: true } },
  },
  test: { environment: 'node', globals: true, include: ['src/**/*.test.ts'] },
})
