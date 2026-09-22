import { defineConfig } from '@playwright/test'

// BASE_URL=http://host:port направляет тесты на уже запущенный экземпляр приложения.
const external = process.env.BASE_URL

export default defineConfig({
  testDir: 'e2e',
  timeout: 60_000,
  use: { baseURL: external ?? 'http://localhost:5173', locale: 'ru-RU' },
  webServer: external ? [] : [
    { command: 'pnpm dev --port 5173 --strictPort', url: 'http://localhost:5173', reuseExistingServer: true },
    {
      command: '../../services/.venv/bin/uvicorn pdfutil.api:app --port 8000 --app-dir ../../services',
      url: 'http://localhost:8000/api/health',
      env: { PDFUTIL_SCRATCH_DIR: 'test-results/scratch' },
      reuseExistingServer: true,
    },
  ],
})
