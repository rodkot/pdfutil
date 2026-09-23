/// <reference types="vitest/config" />
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // У mupdf.js собственный файл .wasm и await на уровне модуля. Исключаем его из предварительной
  // сборки. Для gost-crypto определяем глобальную переменную Node.js global при сборке исходников и
  // подготовке зависимостей в режиме разработки.
  optimizeDeps: { exclude: ['mupdf'], esbuildOptions: { define: { global: 'globalThis' } } },
  define: { global: 'globalThis' },
  worker: { format: 'es' },
  // Загружаем модуль подписания (pkijs и node-forge, около 160 КБ после gzip) только при открытии
  // этого режима. Начальный пакет укладывается в лимит с запасом.
  build: { target: 'esnext', chunkSizeWarningLimit: 800 },
  server: {
    proxy: { '/api': { target: 'http://localhost:8000', ws: true } },
  },
  test: { environment: 'node', globals: true, include: ['src/**/*.test.ts'] },
})
