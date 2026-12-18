/// <reference types="vitest/config" />
import { readFileSync } from 'node:fs'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

const appVersion = process.env.VITE_APP_VERSION?.trim() || JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')).version

export default defineConfig(({ command }) => ({
  plugins: [
    react(),
    tailwindcss(),
    // Для автономной работы сервис-воркер кэширует интерфейс, MuPDF и ресурсы OCR. Документы не
    // кэшируем и ответы /api из кэша не выдаём.
    VitePWA({
      registerType: 'prompt',
      manifest: {
        name: 'PDFUtil',
        short_name: 'PDFUtil',
        description: 'Просмотр, редактирование, сравнение и подпись PDF в браузере',
        lang: 'ru',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        background_color: '#ffffff',
        theme_color: '#e5484d',
        icons: [
          { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: '/icon-512-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // В режиме разработки модули выдаются по запросу, готовых файлов для предварительного
        // кэширования нет.
        globPatterns: command === 'build' ? ['**/*.{js,css,html,svg,png,wasm,woff2}'] : [],
        // Ядра OCR и языковые модели объёмом около 20 МБ загружаются и кэшируются при первом
        // использовании.
        globIgnores: ['tesseract/**', 'tessdata/**'],
        maximumFileSizeToCacheInBytes: 40 * 1024 * 1024,
        navigateFallbackDenylist: [/^\/api\//],
        runtimeCaching: [
          { urlPattern: /\/(tesseract|tessdata)\//, handler: 'CacheFirst', options: { cacheName: 'pdfutil-ocr', expiration: { maxEntries: 20 } } },
          // Прочие ресурсы этого источника за исключением API, включая зависимости сервера разработки.
          { urlPattern: ({ sameOrigin, url }) => sameOrigin && !url.pathname.startsWith('/api/'), handler: 'StaleWhileRevalidate', options: { cacheName: 'pdfutil-app', expiration: { maxEntries: 400 } } },
          { urlPattern: /^https:\/\/fonts\.(googleapis|gstatic)\.com\//, handler: 'CacheFirst', options: { cacheName: 'pdfutil-fonts' } },
        ],
      },
      // Для проверки автономной работы включаем сервис-воркер и при разработке. Ресурсы текущего
      // источника вне /api кэшируем по мере загрузки.
      devOptions: { enabled: true, type: 'module', navigateFallback: 'index.html' },
    }),
  ],
  // У mupdf.js собственный файл .wasm и await на уровне модуля. Исключаем его из предварительной
  // сборки. Для gost-crypto определяем глобальную переменную Node.js global при сборке исходников и
  // подготовке зависимостей в режиме разработки.
  optimizeDeps: { exclude: ['mupdf'], rolldownOptions: { transform: { define: { global: 'globalThis' } } } },
  define: { global: 'globalThis', 'import.meta.env.VITE_APP_VERSION': JSON.stringify(appVersion) },
  // MuPDF определяет Node.js для загрузки модулей файловой системы. Воркер PDF работает только в
  // браузере.
  worker: {
    format: 'es',
    rolldownOptions: {
      transform: { define: { process: 'undefined' } },
      // Rolldown разрешает необязательные импорты до удаления ветки MuPDF для Node.js.
      external: (id, importer) => id === 'module' && !!importer?.endsWith('/mupdf-wasm.js'),
    },
  },
  // Кэшируем библиотеки подписи отдельно от загружаемого по требованию интерфейса.
  build: {
    target: 'esnext',
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'node-forge', test: /[/\\]node_modules[/\\]node-forge[/\\]/ },
            { name: 'pkijs', test: /[/\\]node_modules[/\\]pkijs[/\\]/ },
          ],
        },
      },
    },
  },
  server: {
    proxy: { '/api': { target: 'http://localhost:8000', ws: true } },
  },
  test: { environment: 'node', globals: true, include: ['src/**/*.test.ts', 'scripts/**/*.test.mjs'] },
}))
