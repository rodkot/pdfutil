import * as mupdf from 'mupdf'

/** Запускаем тестовое устройство и освобождаем ресурсы MuPDF до следующей проверки. */
export function inspectPage(page: mupdf.Page, device: mupdf.Device) {
  try {
    page.run(device, mupdf.Matrix.identity)
  } finally {
    device.close()
    device.destroy()
    page.destroy()
  }
}
